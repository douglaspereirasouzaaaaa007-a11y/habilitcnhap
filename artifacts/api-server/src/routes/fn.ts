function imageDimensions(dataUrl: unknown): { width: number; height: number } | null {
  if (typeof dataUrl !== "string" || !dataUrl) return null;
  try {
    const encoded = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    const buffer = Buffer.from(encoded, "base64");

    // PNG: assinatura (8 bytes), IHDR, largura e altura.
    if (
      buffer.length >= 24 &&
      buffer[0] === 0x89 &&
      buffer.subarray(1, 4).toString("ascii") === "PNG"
    ) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }

    // JPEG: procura um marcador SOF que contém altura e largura.
    if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buffer[offset + 1];
        if (marker === 0xd8 || marker === 0xd9) {
          offset += 2;
          continue;
        }
        const segmentLength = buffer.readUInt16BE(offset + 2);
        if (segmentLength < 2 || offset + segmentLength + 2 > buffer.length) break;
        if (
          marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3 ||
          marker === 0xc5 || marker === 0xc6 || marker === 0xc7 ||
          marker === 0xc9 || marker === 0xca || marker === 0xcb ||
          marker === 0xcd || marker === 0xce || marker === 0xcf
        ) {
          return {
            width: buffer.readUInt16BE(offset + 7),
            height: buffer.readUInt16BE(offset + 5),
          };
        }
        offset += segmentLength + 2;
      }
    }
  } catch {
    // Conteúdo ilegível é preservado; nunca deve disparar sobrescrita automática.
  }
  return null;
}

function containsFullPdfPage(row: Record<string, unknown>): boolean {
  const dimensions = [
    imageDimensions(row.image_front),
    imageDimensions(row.image_back),
    imageDimensions(row.image_detail),
    imageDimensions(row.image_qrcode),
  ];
  // Recortes atuais chegam a 608 px e os legados válidos chegam a 1200 px.
  // O fallback defeituoso armazenava a página renderizada inteira (> 1300 px).
  return dimensions.some((dimension) =>
    dimension !== null && Math.max(dimension.width, dimension.height) > 1300
  );
}

import { Router, type IRouter } from "express";
import fs from "node:fs";
import path from "node:path";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { cropPdfBase64, type CropTemplate } from "../lib/pdfCrop";
import { fingerprint, issueAdminSession, readAdminSession, requireAdmin, rateClient, rateLimit, validatedPdf } from "../lib/security";
import { authenticateApiKey, createApiKey, listApiKeys, revokeApiKey } from "../lib/api-keys";
import { legacyImageActions, recoverLegacyImages } from "../lib/legacy-cnh";
import { getAbuseCleanupStatus, runAbuseCleanup } from "../lib/abuse-cleanup";
import { cleanupBackupFile } from "../lib/cleanup-backups";
import { BackupError, exportBackup, importBackup } from "../lib/backups";
import { issueCourseToken, normalizeCourses, readCourseToken } from "../lib/specialized-courses";
import { lookupIntegrationCpf, upsertIntegrationCnh } from "../lib/integration-cnh";

const router: IRouter = Router();

router.use((req, res, next) => {
  if (!["/fn/admin-api", "/fn/auto-process-cnh"].includes(req.path)) return next();
  try {
    for (const target of [req.body, req.body?.updates]) {
      if (target && Object.hasOwn(target, "cursos_especializados")) {
        target.cursos_especializados = normalizeCourses(target.cursos_especializados);
      }
    }
    next();
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
});

router.post("/fn/user-courses", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (!await rateLimit(req, res, "driver-courses", rateClient(req), 120, 60)) return;
  const id = readCourseToken(req.body?.token);
  if (!id) { res.status(401).json({ success: false, error: "Entre novamente para atualizar os cursos." }); return; }
  try {
    const result = await pool.query(`SELECT cursos_especializados, quadro_observacoes_cnh
      FROM cnh_users WHERE id=$1 AND is_active IS DISTINCT FROM false
      AND status IS DISTINCT FROM 'deactivated' AND (expires_at IS NULL OR expires_at > now())`, [id]);
    if (!result.rows.length) { res.status(403).json({ success: false, error: "Cadastro indisponível. Consulte o responsável." }); return; }
    res.json({ success: true, ...result.rows[0] });
  } catch {
    res.status(503).json({ success: false, error: "Não foi possível atualizar os cursos agora." });
  }
});

// Bound credential checks before expensive bcrypt/DB work. Shared counters cannot
// be reset by restarting a service or spreading traffic across autoscale instances.
router.use(async (req, res, next) => {
  if (req.path === "/fn/admin-login" || req.path === "/fn/user-login") {
    const admin = req.path === "/fn/admin-login";
    if (!await rateLimit(req, res, admin ? "admin-login-ip" : "user-login-ip", rateClient(req), admin ? 20 : 120, 900)) return;
    const account = admin ? req.body?.username : req.body?.user_id || req.body?.cpf;
    if (typeof account === "string" && !await rateLimit(req, res, admin ? "admin-login-account" : "user-login-account",
      account.replace(/[.\-\s]/g, ""), admin ? 20 : 120, 900)) return;
    if (!await rateLimit(req, res, "login-global", "all", 1200, 60)) return;
  }
  next();
});

async function limitCreation(req: import("express").Request, res: import("express").Response): Promise<boolean> {
  return await rateLimit(req, res, "create-minute", "all", 30, 60) &&
    await rateLimit(req, res, "create-day", "all", 500, 86400);
}

// Serialize inserts for the same CPF. Validation/rendering happens before this
// transaction, so failed PDFs never produce accounts or passwords.
async function insertCnh(sql: string, values: unknown[], cpf: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [cpf]);
    if (!isDemoCpf(cpf)) {
      const existing = await client.query(
        "SELECT id FROM cnh_users WHERE cpf=$1 AND is_active=true AND status='active' AND (expires_at IS NULL OR expires_at>now()) LIMIT 1", [cpf]);
      if (existing.rows.length) throw new Error("CPF já possui uma CNH ativa; nenhum novo login foi criado.");
    }
    const result = await client.query(sql, values);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────

function generatePassword(length = 8): string {
  const chars = "0123456789";
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => chars[b % chars.length]).join("");
}

function cleanCpf(value?: string | null): string {
  return (value ?? "").replace(/\D/g, "");
}

function formatCpf(value?: string | null): string {
  const d = cleanCpf(value);
  if (d.length !== 11) return value ?? "";
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

const DEMO_CPF = "123.456.789-10";
const DEMO_CPF_CLEAN = "12345678910";
const DEMO_DURATION_MS = 30 * 60 * 1000;

function isDemoCpf(value?: string | null): boolean {
  return cleanCpf(value) === DEMO_CPF_CLEAN;
}

function getDemoExpiresAt(createdAt?: string | null, expiresAt?: string | null): Date {
  const created = createdAt ? new Date(createdAt) : null;
  const explicit = expiresAt ? new Date(expiresAt) : null;
  const fallback = created ? new Date(created.getTime() + DEMO_DURATION_MS) : new Date(Date.now() + DEMO_DURATION_MS);
  if (!explicit) return fallback;
  return explicit.getTime() < fallback.getTime() ? explicit : fallback;
}

/**
 * Normaliza o campo sexo para "Masculino" ou "Feminino".
 * Se for nulo/vazio, infere pelo primeiro nome (heurística para nomes brasileiros).
 */
function normalizeSexo(sexo: string | null | undefined, nome: string | null | undefined): string {
  if (sexo) {
    const s = sexo.trim().toUpperCase().replace(/[^A-Z]/g, "");
    if (["M", "MASC", "MASCULINO", "MALE", "H", "HOMEM"].includes(s)) return "Masculino";
    if (["F", "FEM", "FEMININO", "FEMALE", "MULHER"].includes(s)) return "Feminino";
  }
  // Infere pelo primeiro nome: nomes brasileiros terminados em 'a' são femininos em ~95% dos casos
  if (nome) {
    const primeiro = nome.trim().split(/\s+/)[0]
      .toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // remove acentos
    if (primeiro.endsWith("a")) return "Feminino";
    return "Masculino";
  }
  return "";
}

function normalizeCpfVariants(cpf?: string | null): string[] {
  const rawDigits = String(cpf ?? "").replace(/\D/g, "");
  const digitsOnly = rawDigits.length > 0 && rawDigits.length < 11 ? rawDigits.padStart(11, "0") : rawDigits;
  const unpadded = digitsOnly.replace(/^0+/, "") || digitsOnly;
  const formatted = digitsOnly.length === 11
    ? `${digitsOnly.slice(0, 3)}.${digitsOnly.slice(3, 6)}.${digitsOnly.slice(6, 9)}-${digitsOnly.slice(9)}`
    : cpf;
  return [...new Set([cpf, rawDigits, digitsOnly, unpadded, formatted].filter(Boolean) as string[])];
}

const USER_SELECT_COLS = [
  "id", "username", "nome", "cpf", "plain_password", "sexo", "categoria",
  "uf_emissao", "data_validade", "data_emissao", "registro", "data_nascimento",
  "local_emissao", "filiacao_mae", "filiacao_pai", "nacionalidade",
  "localidade_nascimento", "tipo_documento", "numero_documento",
  "orgao_expedidor", "uf_expedidor", "historico_emissoes",
  "numero_registro", "numero_formulario_renach", "numero_formulario_cnh",
  "primeira_habilitacao", "municipio_expedidor", "uf_dominio",
  "uf_habilitacao_atual", "numero_pgu", "permissionario",
  "quadro_observacoes_cnh", "cursos_especializados", "foto_condutor", "bloqueios_ativos", "pid",
  "habilitacao_estrangeira", "image_front", "image_back", "image_detail",
  "image_qrcode", "qr_code_url", "status", "expires_at", "is_active",
  "created_at", "veiculos",
].join(", ");

function serializeUserForClient(user: Record<string, any>): Record<string, any> {
  const serialized = { ...user };
  serialized.courses_token = issueCourseToken(String(user.id));
  const userId = encodeURIComponent(String(user.id));
  const imageRoutes: Record<string, string> = {
    image_front: "front",
    image_back: "back",
    image_detail: "detail",
    image_qrcode: "qrcode",
  };

  for (const [field, route] of Object.entries(imageRoutes)) {
    if (typeof serialized[field] === "string" && serialized[field].startsWith("data:")) {
      serialized[field] = `/api/storage/cnh-users/${userId}/images/${route}`;
    }
  }

  if (typeof serialized.foto_condutor === "string" && serialized.foto_condutor.startsWith("data:")) {
    serialized.foto_condutor = `/api/storage/cnh-users/${userId}/photo`;
  }

  if (Array.isArray(serialized.veiculos)) {
    serialized.veiculos = serialized.veiculos.map((vehicle: Record<string, any>, index: number) => {
      if (!vehicle || typeof vehicle !== "object") return vehicle;
      const result = { ...vehicle };
      if (typeof result.crlv_url === "string" && result.crlv_url.startsWith("data:")) {
        const vehicleKey = encodeURIComponent(String(result.id ?? index));
        result.crlv_url = `/api/storage/cnh-users/${userId}/vehicles/${vehicleKey}/crlv`;
      }
      return result;
    });
  }

  return serialized;
}

function normalizeVehicle(
  input: Record<string, any>,
  existing: Record<string, any> = {},
  forcedId?: string,
): Record<string, any> {
  const id = String(forcedId || existing.id || input.id || Math.random().toString(36).slice(2));
  const merged: Record<string, any> = { ...existing, ...input, id };
  delete merged.crlv_pdf_base64;

  if (input.crlv_pdf_base64) {
    const raw = String(input.crlv_pdf_base64);
    merged.crlv_url = raw.startsWith("data:") ? raw : `data:application/pdf;base64,${raw}`;
  } else if (input.crlv_url === undefined && existing.crlv_url !== undefined) {
    merged.crlv_url = existing.crlv_url;
  }

  for (const key of ["marca_modelo", "placa", "tipo", "combustivel", "cor"]) {
    if (typeof merged[key] === "string") merged[key] = merged[key].trim().toUpperCase();
  }
  if (typeof merged.renavam === "string") merged.renavam = merged.renavam.replace(/\D/g, "");
  return merged;
}

function serializeVehiclesForClient(userId: string, vehicles: unknown[]): unknown[] {
  const withStableClientIds = vehicles.map((vehicle, index) => {
    if (!vehicle || typeof vehicle !== "object") return vehicle;
    const current = vehicle as Record<string, any>;
    return current.id ? current : { ...current, id: `legacy-${index}` };
  });
  return serializeUserForClient({ id: userId, veiculos: withStableClientIds }).veiculos ?? [];
}

function findVehicleIndex(vehicles: Record<string, any>[], vehicleId: unknown): number {
  const key = String(vehicleId ?? "");
  const exact = vehicles.findIndex((vehicle) => String(vehicle?.id ?? "") === key);
  if (exact >= 0) return exact;
  const legacy = key.match(/^legacy-(\d+)$/);
  return legacy ? Number(legacy[1]) : -1;
}

async function verifyAdmin(username: string, password: string): Promise<boolean> {
  const result = await pool.query(
    "SELECT id FROM admin_users WHERE username = $1 AND password_hash = crypt($2, password_hash)",
    [username, password]
  );
  return (result.rows?.length ?? 0) > 0;
}

// ── /fn/admin-login ───────────────────────────────────────────────────────────

router.post("/fn/admin-login", async (req, res): Promise<void> => {
  try {
    const { username, password, pin, verify_pin, set_pin, new_pin } = req.body ?? {};

    if (verify_pin && pin) {
      const challenge = await readAdminSession(req.get("x-admin-token"), "pin");
      if (!challenge || challenge.username !== username) {
        res.status(401).json({ success: false, error: "Confirme a senha antes de informar o PIN." });
        return;
      }
      const result = await pool.query(
        "SELECT id, username FROM admin_users WHERE username = $1 AND pin_hash = crypt($2, pin_hash)",
        [username, String(pin)]
      );
      if (!result.rows?.length) {
        res.json({ success: false, error: "PIN incorreto" });
        return;
      }
      res.locals.auditActor = `admin:${result.rows[0].id}`;
      res.json({ success: true, admin: result.rows[0], token: await issueAdminSession(username) });
      return;
    }

    if (set_pin && new_pin && password) {
      const valid = await verifyAdmin(username, password);
      if (!valid) {
        res.json({ success: false, error: "Credenciais inválidas" });
        return;
      }
      const current = await pool.query("SELECT has_pin FROM admin_users WHERE username=$1", [username]);
      if (current.rows[0]?.has_pin || !/^\d{4,6}$/.test(String(new_pin))) {
        res.status(400).json({ success: false, error: "PIN já configurado ou formato inválido. Use as configurações autenticadas para alterá-lo." });
        return;
      }
      await pool.query(
        "UPDATE admin_users SET has_pin = true, pin_hash = crypt($1, gen_salt('bf')) WHERE username = $2",
        [String(new_pin), username]
      );
      res.json({ success: true, token: await issueAdminSession(username) });
      return;
    }

    // Normal login
    const result = await pool.query(
      "SELECT id, username, has_pin FROM admin_users WHERE username = $1 AND password_hash = crypt($2, password_hash)",
      [username, password]
    );
    if (!result.rows?.length) {
      res.json({ success: false, error: "Credenciais inválidas" });
      return;
    }
    const admin = result.rows[0];
    res.locals.auditActor = `admin:${admin.id}`;
    // Password-only challenge cannot access administrative APIs.
    res.json({ success: true, admin, has_pin: !!admin.has_pin, token: await issueAdminSession(username, "pin") });
  } catch (err: unknown) {
    req.log.error({ err }, "admin-login error");
    res.json({ success: false, error: (err as Error).message });
  }
});

// ── /fn/user-login ────────────────────────────────────────────────────────────

router.post("/fn/user-login", async (req, res): Promise<void> => {
  try {
    const { cpf, password, check_only, user_id } = req.body ?? {};
    const variants = normalizeCpfVariants(cpf);

    // Proteção: array vazio causa "cannot determine type of empty array" no PostgreSQL
    if (variants.length === 0 && !user_id) {
      res.json({ success: false, error: "CPF inválido" });
      return;
    }

    const isDemo = isDemoCpf(formatCpf(cpf)) || isDemoCpf(cleanCpf(cpf));

    if (check_only) {
      if (isDemo) {
        res.json({ exists: false, allow_multiple: true, is_demo: true });
        return;
      }
      const ph = variants.map((_, i) => `$${i + 1}`).join(", ");
      let result = await pool.query(
        `SELECT id FROM cnh_users WHERE username = ANY(ARRAY[${ph}]) LIMIT 1`,
        variants
      );
      if (!result.rows?.length) {
        result = await pool.query(
          `SELECT id FROM cnh_users WHERE cpf = ANY(ARRAY[${ph}]) LIMIT 1`,
          variants
        );
      }
      res.json({ exists: (result.rows?.length ?? 0) > 0 });
      return;
    }

    if (isDemo) {
      const demoResult = await pool.query(
        `SELECT ${USER_SELECT_COLS} FROM cnh_users WHERE cpf = $1 AND plain_password = $2 ORDER BY created_at DESC`,
        [DEMO_CPF, password]
      );
      const demoUser = demoResult.rows?.[0];
      if (!demoUser) {
        res.json({ success: false, error: "CPF ou senha inválidos" });
        return;
      }
      if (demoUser.is_active === false || demoUser.status === "deactivated") {
        res.json({ success: false, error: "CNH desativada. Entre em contato com o suporte." });
        return;
      }
      const effectiveExpiry = getDemoExpiresAt(demoUser.created_at, demoUser.expires_at);
      if (effectiveExpiry.getTime() <= Date.now()) {
        await pool.query(
          "UPDATE cnh_users SET status = 'expired', expires_at = $1, updated_at = now() WHERE id = $2",
          [effectiveExpiry.toISOString(), demoUser.id]
        );
        res.json({ success: false, error: "CNH de exemplo expirada. Gere uma nova CNH de demonstração." });
        return;
      }
      const { plain_password: _pw, ...safeDemo } = demoUser;
      const sexoDemoNorm = normalizeSexo(safeDemo.sexo, safeDemo.nome);
      if (sexoDemoNorm && safeDemo.sexo !== sexoDemoNorm) {
        safeDemo.sexo = sexoDemoNorm;
      }
      res.json({
        success: true,
        user: serializeUserForClient({ ...safeDemo, expires_at: effectiveExpiry.toISOString() }),
      });
      return;
    }

    // Revalidação de sessão: usa o ID persistido pelo próprio servidor. Isso
    // mantém compatibilidade com sessões antigas que não guardaram o CPF.
    let result = user_id
      ? await pool.query(
          `SELECT ${USER_SELECT_COLS} FROM cnh_users WHERE id = $1 AND plain_password = $2 LIMIT 1`,
          [user_id, password]
        )
      : { rows: [] };

    // Login normal e fallback da revalidação: procura as variantes do CPF/username.
    const ph = variants.map((_, i) => `$${i + 1}`).join(", ");
    const pwParam = `$${variants.length + 1}`;
    if (!result.rows?.length && variants.length > 0) {
      result = await pool.query(
        `SELECT ${USER_SELECT_COLS} FROM cnh_users
          WHERE (username = ANY(ARRAY[${ph}]) OR cpf = ANY(ARRAY[${ph}]))
            AND plain_password = ${pwParam}
          ORDER BY (is_active=true AND status='active' AND (expires_at IS NULL OR expires_at>now())) DESC,
                   updated_at DESC, created_at DESC LIMIT 1`,
        [...variants, password]
      );
    }
    const user = result.rows?.[0];
    if (!user) {
      res.json({ success: false, error: "CPF ou senha inválidos" });
      return;
    }
    if (user.is_active === false || user.status === "deactivated") {
      res.json({ success: false, error: "CNH desativada. Entre em contato com o suporte." });
      return;
    }
    if (user.expires_at && new Date(user.expires_at).getTime() < Date.now()) {
      await pool.query("UPDATE cnh_users SET status = 'expired', updated_at = now() WHERE id = $1", [user.id]);
      res.json({ success: false, error: "CNH expirada. Entre em contato para renovação." });
      return;
    }
    const { plain_password: _pw2, ...safeUser } = user;
    // Normalização só na resposta: uma leitura não deve regravar dados do cadastro.
    const sexoNorm = normalizeSexo(safeUser.sexo, safeUser.nome);
    if (sexoNorm && safeUser.sexo !== sexoNorm) {
      safeUser.sexo = sexoNorm;
    }
    res.json({ success: true, user: serializeUserForClient(safeUser) });
  } catch (err: unknown) {
    req.log.error({ err }, "user-login error");
    res.json({ success: false, error: (err as Error).message });
  }
});

// ── token validation ──────────────────────────────────────────────────────────

// ── /fn/auto-process-cnh ─────────────────────────────────────────────────────

router.post("/fn/auto-process-cnh", async (req, res): Promise<void> => {
  try {
    const body = req.body ?? {};
    const { action, user_id, image_front, image_back, image_detail, image_qrcode } = body;

    const internalActions = ["update_images", "get_pending", "save_rendered_images", "reprocess_from_pdf", "reprocess_images"];
    if (internalActions.includes(action)) {
      const admin = await readAdminSession(req.get("x-admin-token"));
      if (admin) res.locals.auditActor = `admin:${admin.sub}`;
      // Enumeration is administrative. All legacy image action names must stay
      // compatible with installed APKs, but must ignore caller-supplied bytes.
      if (!admin && action === "get_pending") {
        res.status(401).json({ success: false, error: "Autenticação administrativa obrigatória." });
        return;
      }
      if (!admin && legacyImageActions.includes(action)) {
        res.locals.auditActor = "legacy-canonical-request";
        const result = await recoverLegacyImages({
          load: async () => {
            if (typeof user_id !== "string" || !/^[a-f0-9-]{36}$/i.test(user_id)) return null;
            const stored = await pool.query(
              `SELECT pdf_base64, image_front, image_back, image_detail, image_qrcode
               FROM cnh_users WHERE id=$1 AND is_active=true AND status='active'
               AND (expires_at IS NULL OR expires_at>now()) LIMIT 1`, [user_id]);
            return stored.rows[0] ?? null;
          },
          crop: async (pdf) => {
            if (!await rateLimit(req, res, "pdf-user", user_id, 10, 60) ||
                !await rateLimit(req, res, "pdf-global", "all", 30, 60)) {
              throw new Error("LEGACY_RATE_RESPONSE_SENT");
            }
            const template = await pool.query(
              "SELECT * FROM cnh_crop_template WHERE is_active=true ORDER BY created_at DESC LIMIT 1");
            return cropPdfBase64(pdf, template.rows[0] ?? null);
          },
          save: async (images) => {
            const saved = await pool.query(
              `UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4,
               updated_at=now() WHERE id=$5 AND is_active=true AND status='active'
               AND (expires_at IS NULL OR expires_at>now())`,
              [images.image_front, images.image_back, images.image_detail, images.image_qrcode, user_id]);
            if (!saved.rowCount) throw new Error("Cadastro indisponível para reprocessamento.");
          },
        });
        res.status(result.status).json(result.body);
        return;
      }
      if (!await rateLimit(req, res, "pdf-user", String(user_id ?? "admin"), 10, 60) ||
          !await rateLimit(req, res, "pdf-global", "all", 30, 60)) return;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // AÇÕES INTERNAS DO APP (sem token necessário)
    // ═══════════════════════════════════════════════════════════════════════

    if (action === "get_crop_template") {
      const result = await pool.query(
        "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
      );
      const cropTemplate = result.rows?.[0] ?? null;
      res.json({ success: true, template: cropTemplate, crop_template: cropTemplate });
      return;
    }

    if (action === "update_images") {
      if (!user_id) {
        res.json({ success: false, error: "user_id é obrigatório" });
        return;
      }
      const stored = await pool.query(
        "SELECT pdf_base64 FROM cnh_users WHERE id=$1 LIMIT 1",
        [user_id]
      );
      const pdfB64 = stored.rows?.[0]?.pdf_base64;
      if (!pdfB64) {
        res.status(409).json({ success: false, error: "PDF original não encontrado; imagens existentes foram preservadas." });
        return;
      }
      const tmplResult = await pool.query(
        "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
      );
      const cropped = await cropPdfBase64(pdfB64, tmplResult.rows?.[0] ?? null);
      await pool.query(
        "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, updated_at=now() WHERE id=$5",
        [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, user_id]
      );
      res.json({ success: true, canonical: true,
        image_front: `/api/storage/cnh-users/${user_id}/images/front`,
        image_back: `/api/storage/cnh-users/${user_id}/images/back`,
        image_detail: `/api/storage/cnh-users/${user_id}/images/detail`,
        image_qrcode: `/api/storage/cnh-users/${user_id}/images/qrcode` });
      return;
    }

    if (action === "get_pending") {
      const result = await pool.query(
        "SELECT id, cpf, username FROM cnh_users WHERE image_front IS NULL ORDER BY created_at DESC"
      );
      res.json({ success: true, users: result.rows });
      return;
    }

    // ── get_crop_template: devolve o template ativo sem exigir autenticação ─────
    if (action === "get_crop_template") {
      const result = await pool.query(
        "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
      );
      res.json({ success: true, crop_template: result.rows?.[0] ?? null });
      return;
    }

    // ── save_rendered_images: recebe as 4 imagens geradas pelo browser ────────
    // O browser usa o renderizador nativo do Chrome (pdfProcessor.ts) para garantir
    // qualidade e compatibilidade — sem depender de pdf-to-png-converter no servidor.
    if (action === "save_rendered_images") {
      const { user_id } = body;
      if (!user_id) {
        res.json({ success: false, error: "user_id é obrigatório" });
        return;
      }
      try {
        const stored = await pool.query(
          "SELECT pdf_base64 FROM cnh_users WHERE id=$1 LIMIT 1",
          [user_id]
        );
        const pdfB64 = stored.rows?.[0]?.pdf_base64;
        if (!pdfB64) {
          res.status(409).json({ success: false, error: "PDF original não encontrado; imagens existentes foram preservadas." });
          return;
        }
        const tmplResult = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const cropped = await cropPdfBase64(pdfB64, tmplResult.rows?.[0] ?? null);
        await pool.query(
          "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, updated_at=now() WHERE id=$5",
          [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, user_id]
        );
        res.json({ success: true, canonical: true });
      } catch (err) {
        req.log.error({ err }, "save_rendered_images error");
        res.json({ success: false, error: (err as Error).message });
      }
      return;
    }

    // ── reprocess_from_pdf: recebe pdf_base64 do client e processa server-side ─
    if (action === "reprocess_from_pdf") {
      const { pdf_base64: pdfB64 } = body;
      if (!user_id || !pdfB64) {
        res.json({ success: false, error: "user_id e pdf_base64 são obrigatórios" });
        return;
      }
      try {
        const tmplResult = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const tmpl = tmplResult.rows?.[0] as Partial<CropTemplate> | undefined;
        const rawB64FromPdf = validatedPdf(pdfB64);
        const cropped = await cropPdfBase64(rawB64FromPdf, tmpl ?? null);
        await pool.query(
          "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, pdf_base64=$5, updated_at=now() WHERE id=$6",
          [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, rawB64FromPdf, user_id]
        );
        // Salvar também em /tmp
        try {
          const userRow2 = await pool.query("SELECT cpf FROM cnh_users WHERE id=$1", [user_id]);
          const cpfTmp = (userRow2.rows[0]?.cpf ?? "").replace(/\D/g, "");
          if (cpfTmp) {
            const UPLOADS_ROOT = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
            const pdfDir = path.join(UPLOADS_ROOT, "cnh-images", cpfTmp);
            fs.mkdirSync(pdfDir, { recursive: true });
            fs.writeFileSync(path.join(pdfDir, "original.pdf"), Buffer.from(rawB64FromPdf, "base64"));
          }
        } catch { /* best-effort */ }
        res.json({
          success: true,
          image_front: cropped.image_front, image_back: cropped.image_back,
          image_detail: cropped.image_detail, image_qrcode: cropped.image_qrcode,
        });
      } catch (cropErr) {
        req.log.error({ err: cropErr }, "reprocess_from_pdf error");
        res.json({ success: false, error: `Falha ao recortar PDF: ${(cropErr as Error).message}` });
      }
      return;
    }

    // ── reprocess_images: processa o PDF armazenado e devolve as 4 imagens ──
    // Compatibilidade legada: só usa o PDF já armazenado; limitado acima.
    if (action === "reprocess_images") {
      if (!user_id) {
        res.json({ success: false, error: "user_id é obrigatório" });
        return;
      }
      const userRow = await pool.query(
        `SELECT id, image_front, cpf FROM cnh_users WHERE id = $1 LIMIT 1`,
        [user_id]
      );
      const u = userRow.rows?.[0];
      if (!u) {
        res.json({ success: false, error: "Usuário não encontrado" });
        return;
      }

      // Só reprocessa se image_front contém o PDF bruto (crop falhou na criação)
      const storedFront: string = u.image_front ?? "";
      const isPdfBase64 = storedFront.startsWith("data:application/pdf") ||
                          storedFront.startsWith("data:application/octet-stream");
      if (!storedFront || !isPdfBase64) {
        res.json({ success: false, error: "Nenhum PDF disponível para reprocessar." });
        return;
      }

      try {
        const tmplResult = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const tmpl = tmplResult.rows?.[0] as Partial<CropTemplate> | undefined;
        const cropped = await cropPdfBase64(storedFront, tmpl ?? null);

        await pool.query(
          "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, updated_at=now() WHERE id=$5",
          [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, user_id]
        );

        res.json({
          success: true,
          image_front:  cropped.image_front,
          image_back:   cropped.image_back,
          image_detail: cropped.image_detail,
          image_qrcode: cropped.image_qrcode,
        });
      } catch (cropErr) {
        req.log.error({ err: cropErr }, "reprocess_images crop error");
        res.json({ success: false, error: `Falha ao recortar PDF: ${(cropErr as Error).message}` });
      }
      return;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // API EXTERNA — validação do token obrigatória para todas as ações abaixo
    // ═══════════════════════════════════════════════════════════════════════

    const apiKeyId = await authenticateApiKey(req.get("x-api-key"));
    if (!apiKeyId) {
      res.status(401).json({
        success: false,
        error: "API key inválida ou revogada. Envie uma chave ativa no header 'x-api-key'.",
      });
      return;
    }
    res.locals.auditActor = `integration:${apiKeyId}`;
    if (!await rateLimit(req, res, "integration-minute", apiKeyId, 120, 60)) return;

    if (action === "consultar_cpf") {
      res.set("Cache-Control", "no-store");
      if (typeof body.cpf !== "string" || cleanCpf(body.cpf).length !== 11) {
        res.status(400).json({ success: false, error: "Informe um CPF com 11 dígitos." });
        return;
      }
      const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
      const protocol = forwarded === "https" || forwarded === "http" ? forwarded : req.protocol;
      const result = await lookupIntegrationCpf(body.cpf, `${protocol}://${req.get("host")}`);
      res.json(result);
      return;
    }

    // ── Busca auxiliar de CNH por CPF ──────────────────────────────────────
    async function findByCpf(cpfRaw: string) {
      const cpfF = formatCpf(cpfRaw);
      const r = await pool.query(
        `SELECT id, cpf, username, is_active, status, expires_at, veiculos, cursos_especializados, quadro_observacoes_cnh
         FROM cnh_users WHERE regexp_replace(cpf, '[^0-9]', '', 'g')=$1 OR username=ANY($2::text[])
         ORDER BY (is_active=true AND status='active') DESC, (username=$3) DESC, created_at DESC LIMIT 1`,
        [cleanCpf(cpfRaw), [cpfF, cleanCpf(cpfRaw)], cpfF]
      );
      return { row: r.rows?.[0] ?? null, cpfFmt: cpfF };
    }

    // ── AÇÃO: reprocess_by_cpf — reprocessa CNH via CPF + PDF ─────────────
    if (action === "reprocess_by_cpf") {
      const { cpf } = body;
      // Aceita qualquer nome de campo que o sistema externo use para o PDF
      const pdfB64 = body.pdf_base64 || body.pdf || body.pdf_file ||
                     body.arquivo_pdf || body.cnh_pdf || body.documento_pdf || body.file || null;
      if (!cpf || !pdfB64) {
        res.status(400).json({ success: false, error: "'cpf' e 'pdf_base64' são obrigatórios." });
        return;
      }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) {
        res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` });
        return;
      }
      try {
        const tmplResult = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const tmpl = tmplResult.rows?.[0] as Partial<CropTemplate> | undefined;
        const rawB64Reprocess = validatedPdf(pdfB64);
        const cropped = await cropPdfBase64(rawB64Reprocess, tmpl ?? null);
        await pool.query(
          "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, pdf_base64=$5, updated_at=now() WHERE id=$6",
          [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, rawB64Reprocess, row.id]
        );
        // Salvar também em /tmp para acesso imediato
        try {
          const UPLOADS_ROOT = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
          const pdfDir = path.join(UPLOADS_ROOT, "cnh-images", cpfFmt);
          fs.mkdirSync(pdfDir, { recursive: true });
          fs.writeFileSync(path.join(pdfDir, "original.pdf"), Buffer.from(rawB64Reprocess, "base64"));
        } catch { /* best-effort */ }
        res.json({
          success: true,
          cpf: cpfFmt,
          message: "Imagens reprocessadas e salvas com sucesso.",
          images_processed: true,
        });
      } catch (cropErr) {
        req.log.error({ err: cropErr }, "reprocess_by_cpf error");
        res.json({ success: false, error: `Falha ao recortar PDF: ${(cropErr as Error).message}` });
      }
      return;
    }

    // ── AÇÃO: bulk_reprocess_pdfs — reenvia PDFs em lote e reprocessa tudo ──
    if (action === "bulk_reprocess_pdfs") {
      const pdfs: Array<{ cpf?: string; pdf_base64?: string; pdf?: string }> = Array.isArray(body.pdfs) ? body.pdfs : [];
      if (pdfs.length > 20) {
        res.status(400).json({ success: false, error: "Máximo de 20 PDFs por lote." });
        return;
      }
      if (!pdfs.length) {
        res.status(400).json({ success: false, error: "'pdfs' deve ser um array não-vazio de objetos {cpf, pdf_base64}." });
        return;
      }

      const tmplResult = await pool.query(
        "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
      );
      const tmpl = tmplResult.rows?.[0] as Partial<CropTemplate> | undefined;

      const results: Array<{ cpf: string; success: boolean; error?: string }> = [];

      for (const item of pdfs) {
        const cpfRaw = item.cpf ?? "";
        const pdfB64 = item.pdf_base64 || item.pdf || "";
        const cpfClean = cpfRaw.replace(/\D/g, "");
        const cpfFmt = cpfClean.length === 11
          ? `${cpfClean.slice(0,3)}.${cpfClean.slice(3,6)}.${cpfClean.slice(6,9)}-${cpfClean.slice(9)}`
          : cpfRaw;

        if (!cpfClean || !pdfB64) {
          results.push({ cpf: cpfFmt || cpfRaw, success: false, error: "cpf ou pdf_base64 ausente" });
          continue;
        }

        try {
          const rowRes = await pool.query(
            "SELECT id FROM cnh_users WHERE translate(cpf,'.-/','') = $1 LIMIT 1",
            [cpfClean]
          );
          if (!rowRes.rows.length) {
            results.push({ cpf: cpfFmt, success: false, error: "CPF não encontrado no sistema" });
            continue;
          }
          const rowId = rowRes.rows[0].id;

          const rawB64 = validatedPdf(pdfB64);
          const cropped = await cropPdfBase64(rawB64, tmpl ?? null);

          await pool.query(
            `UPDATE cnh_users
               SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4,
                   pdf_base64=$5, updated_at=now()
             WHERE id=$6`,
            [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, rawB64, rowId]
          );

          // Salvar em /tmp também para acesso imediato
          try {
            const UPLOADS_ROOT = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
            const pdfDir = path.join(UPLOADS_ROOT, "cnh-images", cpfFmt);
            fs.mkdirSync(pdfDir, { recursive: true });
            fs.writeFileSync(path.join(pdfDir, "original.pdf"), Buffer.from(rawB64, "base64"));
          } catch { /* best-effort */ }

          results.push({ cpf: cpfFmt, success: true });
          req.log.info({ cpf: cpfFmt }, "[bulk_reprocess] ✓ CPF reprocessado");
        } catch (err) {
          req.log.error({ err, cpf: cpfFmt }, "[bulk_reprocess] erro");
          results.push({ cpf: cpfFmt, success: false, error: (err as Error).message });
        }
      }

      const ok = results.filter(r => r.success).length;
      const fail = results.filter(r => !r.success).length;
      res.json({
        success: true,
        total: results.length,
        processed: ok,
        failed: fail,
        results,
      });
      return;
    }

    // ── AÇÃO: delete ───────────────────────────────────────────────────────
    if (action === "delete") {
      const { cpf } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { cpfFmt } = await findByCpf(cpf);
      await pool.query("DELETE FROM cnh_users WHERE cpf = $1", [cpfFmt]);
      res.json({ success: true, message: `CNH do CPF ${cpfFmt} excluída com sucesso.` });
      return;
    }

    // ── AÇÃO: deactivate ───────────────────────────────────────────────────
    if (action === "deactivate") {
      const { cpf } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { cpfFmt } = await findByCpf(cpf);
      await pool.query(
        "UPDATE cnh_users SET is_active=false, status='deactivated', updated_at=now() WHERE cpf=$1",
        [cpfFmt]
      );
      res.json({ success: true, message: `CNH do CPF ${cpfFmt} desativada.` });
      return;
    }

    // ── AÇÃO: activate ─────────────────────────────────────────────────────
    if (action === "activate") {
      const { cpf } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { cpfFmt } = await findByCpf(cpf);
      await pool.query(
        "UPDATE cnh_users SET is_active=true, status='active', updated_at=now() WHERE cpf=$1",
        [cpfFmt]
      );
      res.json({ success: true, message: `CNH do CPF ${cpfFmt} reativada.` });
      return;
    }

    // ── AÇÃO: renew ────────────────────────────────────────────────────────
    if (action === "renew") {
      const { cpf, days } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const renewDays = Number.isFinite(Number(days)) && Number(days) > 0 ? Number(days) : 60;
      const { cpfFmt } = await findByCpf(cpf);
      const newExpiry = new Date(Date.now() + renewDays * 86400000).toISOString();
      await pool.query(
        "UPDATE cnh_users SET expires_at=$1, is_active=true, status='active', updated_at=now() WHERE cpf=$2",
        [newExpiry, cpfFmt]
      );
      res.json({ success: true, expires_at: newExpiry, expires_in_days: renewDays, message: `CNH renovada por ${renewDays} dias.` });
      return;
    }

    // ── AÇÃO: status ───────────────────────────────────────────────────────
    if (action === "status") {
      const { cpf } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) { res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` }); return; }
      const expired = row.expires_at ? new Date(row.expires_at) < new Date() : false;
      res.json({
        success: true,
        cpf: cpfFmt,
        is_active: row.is_active,
        status: expired ? "expired" : row.status,
        expires_at: row.expires_at,
      });
      return;
    }

    // ── AÇÃO: update_password ──────────────────────────────────────────────
    if (action === "update_password") {
      const { cpf, new_password } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      if (!new_password) { res.status(400).json({ success: false, error: "'new_password' é obrigatório." }); return; }
      const { cpfFmt } = await findByCpf(cpf);
      await pool.query(
        "UPDATE cnh_users SET password_hash=crypt($1,gen_salt('bf')), plain_password=$1, updated_at=now() WHERE cpf=$2",
        [String(new_password), cpfFmt]
      );
      res.json({ success: true, message: "Senha atualizada com sucesso." });
      return;
    }

    if (action === "get_courses" || action === "update_courses") {
      if (!body.cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { row, cpfFmt } = await findByCpf(body.cpf);
      if (!row) { res.status(404).json({ success: false, error: "CNH não encontrada." }); return; }
      if (action === "get_courses") {
        res.json({ success: true, cpf: cpfFmt, cursos_especializados: row.cursos_especializados, quadro_observacoes_cnh: row.quadro_observacoes_cnh });
      } else {
        if (!Array.isArray(body.cursos_especializados)) { res.status(400).json({ success: false, error: "Informe cursos_especializados; [] remove todos." }); return; }
        await pool.query("UPDATE cnh_users SET cursos_especializados=$1::jsonb, updated_at=now() WHERE id=$2",
          [JSON.stringify(body.cursos_especializados), row.id]);
        res.json({ success: true, cpf: cpfFmt, cursos_especializados: body.cursos_especializados, message: "Cursos atualizados. Documentos e login preservados." });
      }
      return;
    }

    // ── AÇÃO: update_user ──────────────────────────────────────────────────
    if (action === "update_user") {
      const { cpf, updates } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      if (!updates || typeof updates !== "object") { res.status(400).json({ success: false, error: "'updates' deve ser um objeto." }); return; }
      const { cpfFmt } = await findByCpf(cpf);
      const safe = { ...updates };
      delete safe.password_hash; delete safe.id; delete safe.cpf; delete safe.username;
      if (Object.keys(safe).some(k => !/^[a-z_]+$/.test(k))) { res.status(400).json({ success: false, error: "Campo inválido." }); return; }
      if (Object.hasOwn(safe, "cursos_especializados")) safe.cursos_especializados = JSON.stringify(safe.cursos_especializados);
      safe.updated_at = new Date().toISOString();
      const keys = Object.keys(safe);
      if (!keys.length) { res.json({ success: true }); return; }
      const setClauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(", ");
      await pool.query(
        `UPDATE cnh_users SET ${setClauses} WHERE cpf = $${keys.length + 1}`,
        [...keys.map(k => safe[k]), cpfFmt]
      );
      res.json({ success: true, message: "Dados atualizados com sucesso." });
      return;
    }

    // ── AÇÃO: add_veiculo ──────────────────────────────────────────────────
    if (action === "add_veiculo") {
      const { cpf, veiculos: novosVeiculos } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      if (!Array.isArray(novosVeiculos) || !novosVeiculos.length) {
        res.status(400).json({ success: false, error: "'veiculos' deve ser um array não vazio." });
        return;
      }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) { res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` }); return; }
      const atuais: Record<string, unknown>[] = Array.isArray(row.veiculos) ? row.veiculos : [];
      for (const v of novosVeiculos) {
        const id = String(v?.id || Math.random().toString(36).slice(2));
        const novo = normalizeVehicle(v, {}, id);
        const idx = atuais.findIndex(a => a?.id === id || (a?.placa && a?.placa === v?.placa));
        if (idx >= 0) atuais[idx] = normalizeVehicle(novo, atuais[idx], String(atuais[idx].id || id));
        else atuais.push(novo);
      }
      await pool.query(
        "UPDATE cnh_users SET veiculos=$1::jsonb, updated_at=now() WHERE cpf=$2",
        [JSON.stringify(atuais), cpfFmt]
      );
      res.json({
        success: true,
        total_veiculos: atuais.length,
        veiculos: serializeVehiclesForClient(String(row.id), atuais),
        message: "Veículo(s) adicionado(s)/atualizado(s) com sucesso.",
      });
      return;
    }

    // ── AÇÕES DE VEÍCULOS PARA SISTEMAS EXTERNOS ──────────────────────────
    if (action === "list_veiculos") {
      const { cpf } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) { res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` }); return; }
      const atuais = Array.isArray(row.veiculos) ? row.veiculos : [];
      res.json({
        success: true,
        total_veiculos: atuais.length,
        veiculos: serializeVehiclesForClient(String(row.id), atuais),
      });
      return;
    }

    if (action === "update_veiculo") {
      const { cpf, veiculo_id, veiculo } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      if (!veiculo_id) { res.status(400).json({ success: false, error: "'veiculo_id' é obrigatório." }); return; }
      if (!veiculo || typeof veiculo !== "object" || Array.isArray(veiculo)) {
        res.status(400).json({ success: false, error: "'veiculo' deve ser um objeto." });
        return;
      }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) { res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` }); return; }
      const atuais: Record<string, any>[] = Array.isArray(row.veiculos) ? row.veiculos : [];
      const idx = findVehicleIndex(atuais, veiculo_id);
      if (idx < 0 || idx >= atuais.length) {
        res.status(404).json({ success: false, error: "Veículo não encontrado." });
        return;
      }
      atuais[idx] = normalizeVehicle(veiculo, atuais[idx], String(veiculo_id));
      await pool.query("UPDATE cnh_users SET veiculos=$1::jsonb, updated_at=now() WHERE id=$2", [JSON.stringify(atuais), row.id]);
      const serialized = serializeVehiclesForClient(String(row.id), atuais);
      res.json({ success: true, veiculo: serialized[idx], veiculos: serialized, message: "Veículo atualizado com sucesso." });
      return;
    }

    if (action === "delete_veiculo") {
      const { cpf, veiculo_id } = body;
      if (!cpf) { res.status(400).json({ success: false, error: "'cpf' é obrigatório." }); return; }
      if (!veiculo_id) { res.status(400).json({ success: false, error: "'veiculo_id' é obrigatório." }); return; }
      const { row, cpfFmt } = await findByCpf(cpf);
      if (!row) { res.status(404).json({ success: false, error: `CPF ${cpfFmt} não encontrado.` }); return; }
      const atuais: Record<string, any>[] = Array.isArray(row.veiculos) ? row.veiculos : [];
      const idx = findVehicleIndex(atuais, veiculo_id);
      if (idx < 0 || idx >= atuais.length) {
        res.status(404).json({ success: false, error: "Veículo não encontrado." });
        return;
      }
      const filtered = atuais.filter((_, index) => index !== idx);
      await pool.query("UPDATE cnh_users SET veiculos=$1::jsonb, updated_at=now() WHERE id=$2", [JSON.stringify(filtered), row.id]);
      res.json({
        success: true,
        total_veiculos: filtered.length,
        veiculos: serializeVehiclesForClient(String(row.id), filtered),
        message: "Veículo removido com sucesso.",
      });
      return;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // CRIAÇÃO DE CNH (sem campo "action" — fluxo principal)
    // ═══════════════════════════════════════════════════════════════════════

    const {
      cpf, nome,
      sexo, categoria: categoriaBdy, uf_emissao: uf_emissaoBdy, data_emissao,
      data_validade: data_validadeBdy,
      registro: registroBdy, data_nascimento, local_emissao: local_emissaoBdy,
      filiacao_mae: filiacao_maeBdy, filiacao_pai: filiacao_paiBdy,
      nacionalidade, duration_days, veiculos, webhook_url,
      image_front: imgFrontBody, image_back: imgBackBody,
      image_detail: imgDetailBody, image_qrcode: imgQrBody,
      pdf_base64,
      localidade_nascimento: localidade_nascimentoBdy, tipo_documento, numero_documento,
      orgao_expedidor, uf_expedidor, numero_registro: numero_registroBdy,
      numero_formulario_renach: numero_formulario_renachBdy, numero_formulario_cnh,
      primeira_habilitacao: primeira_habilitacaoBdy, municipio_expedidor,
      quadro_observacoes_cnh: quadro_observacoes_cnhBdy, numero_pgu, permissionario: permissionarioBdy,
      // Campos de senha — aceita "senha" ou "password"
      senha: senhaBdy, password: passwordBdy,
      // Foto do condutor — aceita qualquer dos nomes que o sistema externo pode enviar
      foto_condutor: fotoCondutorBdy, foto_base64, foto_3x4, foto_url,
      // Campos alternativos que sistemas externos podem usar
      cat_hab, validade, uf, local: localBdy,
      nome_mae, nome_pai,
      local_nascimento, data_primeira_habilitacao,
      nro_registro, espelho, renach, qr_url, qrcode_url,
      observacoes, permissao,
      // Aliases para o PDF — o sistema externo pode enviar em vários nomes
      pdf: pdfAlias, pdf_file: pdfFile, arquivo_pdf: arquivoPdf,
      cnh_pdf: cnhPdf, documento_pdf: docPdf, file: fileAlias,
    } = body;

    // Normalização: resolve aliases dos campos vindos do sistema externo
    const senha          = senhaBdy || passwordBdy;
    const categoria      = categoriaBdy || cat_hab;
    const data_validade  = data_validadeBdy || validade;
    const uf_emissao     = uf_emissaoBdy || uf;
    const local_emissao  = local_emissaoBdy || localBdy;
    const registro       = registroBdy || nro_registro || espelho;
    const filiacao_mae   = filiacao_maeBdy || nome_mae;
    const filiacao_pai   = filiacao_paiBdy || nome_pai;
    const localidade_nascimento  = localidade_nascimentoBdy || local_nascimento;
    const primeira_habilitacao   = primeira_habilitacaoBdy || data_primeira_habilitacao;
    const numero_registro        = numero_registroBdy || espelho;
    const numero_formulario_renach = numero_formulario_renachBdy || renach;
    const quadro_observacoes_cnh = quadro_observacoes_cnhBdy || observacoes;
    const permissionario         = permissionarioBdy || permissao;
    // Foto do condutor: prioridade foto_condutor > foto_base64 > foto_3x4 > foto_url
    const foto_condutor = fotoCondutorBdy || foto_base64 || foto_3x4 || foto_url || null;
    // PDF: aceita qualquer nome que o sistema externo possa usar
    let pdf_base64_resolved = pdf_base64 || pdfAlias || pdfFile || arquivoPdf || cnhPdf || docPdf || fileAlias || null;

    if (action && action !== "create") {
      res.status(400).json({ success: false, error: "Ação desconhecida." });
      return;
    }
    if (!await limitCreation(req, res)) return;
    try {
      pdf_base64_resolved = validatedPdf(pdf_base64_resolved);
    } catch (err) {
      res.status(422).json({ success: false, error: (err as Error).message });
      return;
    }
    if (typeof cpf !== "string" || cleanCpf(cpf).length !== 11 || typeof nome !== "string" || !nome.trim()) {
      res.status(400).json({ success: false, error: "CPF de 11 dígitos e nome são obrigatórios." });
      return;
    }

    if (!cpf) {
      res.status(400).json({ success: false, error: "O campo 'cpf' é obrigatório." });
      return;
    }
    if (!nome) {
      res.status(400).json({ success: false, error: "O campo 'nome' é obrigatório." });
      return;
    }

    // ── Log diagnóstico: mostra quais campos chegaram (sem imprimir os valores grandes) ──
    const bodyKeys = Object.keys(body ?? {});
    const hasPdf = !!pdf_base64_resolved;
    req.log.info(
      { cpf: formatCpf(cpf), campos: bodyKeys, tem_pdf: hasPdf, pdf_campo: hasPdf
        ? bodyKeys.find(k => ["pdf_base64","pdf","pdf_file","arquivo_pdf","cnh_pdf","documento_pdf","file"].includes(k)) ?? "?"
        : "ausente" },
      "[auto-process-cnh] body recebido"
    );

    const isDemo = isDemoCpf(cpf);
    const cpfFmt = formatCpf(cpf);
    const password = senha || generatePassword();

    const days = Number.isFinite(Number(duration_days)) && Number(duration_days) > 0
      ? Number(duration_days)
      : (isDemo ? 0 : 60);

    const expiresAt = isDemo
      ? new Date(Date.now() + DEMO_DURATION_MS).toISOString()
      : new Date(Date.now() + days * 86400000).toISOString();

    // ── PDF recebido da API externa: processa imediatamente server-side ──
    let imgFront: string | null = null;
    let imgBack: string | null = null;
    let imgDetail: string | null = null;
    let imgQr: string | null = null;
    let imagesProcessed = false;

    // pdf_b64_clean: base64 puro (sem prefixo data:) para persistir no DB
    let pdf_b64_clean: string | null = null;

    if (pdf_base64_resolved) {
      // 1. Salvar o PDF original no /tmp E no banco (persistência entre restarts)
      try {
        const rawB64Save = String(pdf_base64_resolved).startsWith("data:")
          ? String(pdf_base64_resolved).split(",")[1]
          : String(pdf_base64_resolved);
        pdf_b64_clean = rawB64Save;
        const pdfBuf = Buffer.from(rawB64Save, "base64");
        const UPLOADS_ROOT = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
        const pdfDir = path.join(UPLOADS_ROOT, "cnh-images", cpfFmt);
        fs.mkdirSync(pdfDir, { recursive: true });
        fs.writeFileSync(path.join(pdfDir, "original.pdf"), pdfBuf);
        req.log.info({ cpf: cpfFmt, bytes: pdfBuf.length }, "PDF salvo no storage");
      } catch (storageErr) {
        req.log.warn({ err: storageErr }, "Falha ao salvar PDF no storage");
      }

      // 2. Processar imagens server-side imediatamente (pdftoppm + magick)
      try {
        const tmplRow = await pool.query(
          "SELECT front_x,front_y,front_w,front_h,back_x,back_y,back_w,back_h,detail_x,detail_y,detail_w,detail_h,qr_x,qr_y,qr_w,qr_h FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const tmpl: Partial<CropTemplate> | null = tmplRow.rows[0] ?? null;

        req.log.info({ cpf: cpfFmt }, "Iniciando processamento server-side do PDF...");
        const cropped = await cropPdfBase64(String(pdf_base64_resolved), tmpl);
        imgFront  = cropped.image_front;
        imgBack   = cropped.image_back;
        imgDetail = cropped.image_detail;
        imgQr     = cropped.image_qrcode;
        imagesProcessed = true;
        req.log.info({ cpf: cpfFmt }, "✓ PDF processado — 4 imagens geradas com sucesso");
      } catch (cropErr) {
        req.log.error({ err: cropErr }, "PDF rejeitado; nenhum login foi criado");
        res.status(422).json({ success: false, error: "Não foi possível processar o PDF. Nenhum login foi criado." });
        return;
      }
    } else {
      res.status(422).json({ success: false, error: "PDF obrigatório. Nenhum login foi criado." });
      return;
    }

    const insertResult = await upsertIntegrationCnh(
      `INSERT INTO cnh_users (
        username, password_hash, plain_password, nome, cpf,
        sexo, categoria, uf_emissao, data_emissao, data_validade,
        registro, data_nascimento, local_emissao, filiacao_mae, filiacao_pai,
        nacionalidade, localidade_nascimento, tipo_documento, numero_documento,
        orgao_expedidor, uf_expedidor, numero_registro,
        numero_formulario_renach, numero_formulario_cnh,
        primeira_habilitacao, municipio_expedidor,
        quadro_observacoes_cnh, foto_condutor, numero_pgu, permissionario,
        image_front, image_back, image_detail, image_qrcode,
        expires_at, is_active, status, veiculos, webhook_url, pdf_base64, cursos_especializados
      ) VALUES (
        $1, crypt($2, gen_salt('bf')), $2, $3, $1,
        $4,$5,$6,$7,$8,
        $9,$10,$11,$12,$13,
        $14,$15,$16,$17,
        $18,$19,$20,
        $21,$22,
        $23,$24,
        $25,$26,$27,$28,
        $29,$30,$31,$32,
        $33, true, 'active', $34::jsonb, $35, $36, $37::jsonb
      ) ON CONFLICT (username) DO UPDATE SET
        password_hash=EXCLUDED.password_hash, plain_password=EXCLUDED.plain_password,
        nome=EXCLUDED.nome, cpf=EXCLUDED.cpf, sexo=EXCLUDED.sexo,
        categoria=EXCLUDED.categoria, uf_emissao=EXCLUDED.uf_emissao,
        data_emissao=EXCLUDED.data_emissao, data_validade=EXCLUDED.data_validade,
        registro=EXCLUDED.registro, data_nascimento=EXCLUDED.data_nascimento,
        local_emissao=EXCLUDED.local_emissao, filiacao_mae=EXCLUDED.filiacao_mae,
        filiacao_pai=EXCLUDED.filiacao_pai, nacionalidade=EXCLUDED.nacionalidade,
        localidade_nascimento=EXCLUDED.localidade_nascimento,
        tipo_documento=EXCLUDED.tipo_documento, numero_documento=EXCLUDED.numero_documento,
        orgao_expedidor=EXCLUDED.orgao_expedidor, uf_expedidor=EXCLUDED.uf_expedidor,
        numero_registro=EXCLUDED.numero_registro, numero_formulario_renach=EXCLUDED.numero_formulario_renach,
        numero_formulario_cnh=EXCLUDED.numero_formulario_cnh,
        primeira_habilitacao=EXCLUDED.primeira_habilitacao, municipio_expedidor=EXCLUDED.municipio_expedidor,
        quadro_observacoes_cnh=EXCLUDED.quadro_observacoes_cnh,
        foto_condutor=EXCLUDED.foto_condutor, numero_pgu=EXCLUDED.numero_pgu,
        permissionario=EXCLUDED.permissionario, image_front=EXCLUDED.image_front,
        image_back=EXCLUDED.image_back, image_detail=EXCLUDED.image_detail,
        image_qrcode=EXCLUDED.image_qrcode, pdf_base64=EXCLUDED.pdf_base64,
        expires_at=EXCLUDED.expires_at, is_active=true, status='active',
        veiculos=CASE WHEN $38::boolean THEN EXCLUDED.veiculos ELSE cnh_users.veiculos END,
        cursos_especializados=CASE WHEN $39::boolean THEN EXCLUDED.cursos_especializados ELSE cnh_users.cursos_especializados END,
        webhook_url=EXCLUDED.webhook_url,
        created_at=CASE WHEN $40::boolean THEN now() ELSE cnh_users.created_at END,
        updated_at=now()
      RETURNING id`,
      [
        cpfFmt, password, nome,
        normalizeSexo(sexo, nome) || null, categoria ?? null, uf_emissao ?? null, data_emissao ?? null, data_validade ?? null,
        registro ?? null, data_nascimento ?? null, local_emissao ?? null, filiacao_mae ?? null, filiacao_pai ?? null,
        nacionalidade ?? null, localidade_nascimento ?? null, tipo_documento ?? null, numero_documento ?? null,
        orgao_expedidor ?? null, uf_expedidor ?? null, numero_registro ?? null,
        numero_formulario_renach ?? null, numero_formulario_cnh ?? null,
        primeira_habilitacao ?? null, municipio_expedidor ?? null,
        quadro_observacoes_cnh ?? null, foto_condutor ?? null, numero_pgu ?? null, permissionario ?? null,
        imgFront, imgBack, imgDetail, imgQr,
        expiresAt,
        veiculos ? JSON.stringify(
          (Array.isArray(veiculos) ? veiculos : []).map((v: Record<string, unknown>) => {
            const raw = v?.crlv_pdf_base64 ? String(v.crlv_pdf_base64) : null;
            const crlvUrl = raw ? (raw.startsWith("data:") ? raw : `data:application/pdf;base64,${raw}`) : (v?.crlv_url ?? null);
            return { ...v, crlv_pdf_base64: undefined, crlv_url: crlvUrl };
          })
        ) : '[]',
        webhook_url ?? null,
        pdf_b64_clean,
        body.cursos_especializados === undefined ? null : JSON.stringify(body.cursos_especializados),
        veiculos !== undefined, body.cursos_especializados !== undefined, isDemo,
      ], cpfFmt
    );

    const userId = insertResult.rows[0]?.id as string;

    res.json({
      success: true,
      user_id: userId,
      cpf: cpfFmt,
      login: cpfFmt,
      password,
      is_demo: isDemo,
      expires_at: expiresAt,
      images_processed: imagesProcessed,
      replaced: insertResult.replaced,
      ...(isDemo ? { expires_in_minutes: 30 } : { expires_in_days: days }),
      message: isDemo
        ? "CNH de exemplo criada com sucesso. Válida por 30 minutos."
        : `CNH ${insertResult.replaced ? "substituída" : "criada"} com sucesso. Válida por ${days} dias.${imagesProcessed ? " Imagens recortadas automaticamente do PDF." : ""}`,
    });
  } catch (err: unknown) {
    if (res.headersSent) return;
    req.log.error({ err }, "auto-process-cnh error");
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

// ── /fn/cleanup-demo-cnh ─────────────────────────────────────────────────────

router.post("/fn/cleanup-demo-cnh", requireAdmin, async (req, res): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id, cpf, username, created_at, expires_at, plain_password, webhook_url
       FROM cnh_users
       WHERE cpf = $1 AND (
         (expires_at IS NOT NULL AND expires_at < now())
         OR (expires_at IS NULL AND created_at + interval '30 minutes' < now())
       )`,
      [DEMO_CPF]
    );
    const expired = result.rows ?? [];
    let deletedCount = 0;
    for (const user of expired) {
      if (user.webhook_url) {
        try {
          await fetch(user.webhook_url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              event: "demo_cnh_expired",
              user_id: user.id,
              cpf: DEMO_CPF,
              password: user.plain_password,
              expired_at: new Date().toISOString(),
            }),
          });
        } catch { /* best-effort */ }
      }
      await pool.query("DELETE FROM cnh_users WHERE id = $1", [user.id]);
      deletedCount++;
    }
    res.json({ success: true, deleted: deletedCount });
  } catch (err: unknown) {
    req.log.error({ err }, "cleanup-demo-cnh error");
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

// ── /fn/admin-api ─────────────────────────────────────────────────────────────

router.post("/fn/admin-api", requireAdmin, async (req, res): Promise<void> => {
  try {
    const body = req.body ?? {};
    const { action } = body;
    const admin_username = res.locals.adminUsername;
    if (!await rateLimit(req, res, "admin-api-minute", res.locals.auditActor, 300, 60)) return;

    switch (action) {
      case "abuse_cleanup_status": {
        res.json({ success: true, ...await getAbuseCleanupStatus() });
        return;
      }
      case "abuse_cleanup_start": {
        if (body.confirm !== "EXCLUIR SOMENTE LULA É 22 SEM DOCUMENTOS") {
          res.status(400).json({ success: false, error: "Confirmação da limpeza obrigatória." });
          return;
        }
        void runAbuseCleanup(res.locals.auditActor).catch(() => {
          // The worker logs the stop; failed backup/transaction never deletes its batch.
        });
        res.status(202).json({ success: true, message: "Limpeza iniciada com backup privado obrigatório por lote." });
        return;
      }
      case "abuse_cleanup_download_backup": {
        const file = cleanupBackupFile(String(body.backup_id ?? ""));
        const [exists] = await file.exists();
        if (!exists) {
          res.status(404).json({ success: false, error: "Backup não encontrado." });
          return;
        }
        res.setHeader("Content-Type", "application/gzip");
        res.setHeader("Content-Disposition", `attachment; filename="backup-cadastros-${body.backup_id}"`);
        res.setHeader("Cache-Control", "no-store");
        file.createReadStream().on("error", error => {
          req.log.error({ err: error }, "Falha ao ler backup da limpeza");
          res.destroy(error);
        }).pipe(res);
        return;
      }
      case "list": {
        // Colunas mínimas para os cards — sem campos pesados e sem base64.
        // Suporta paginação (offset) e busca server-side (search_query) para escalar a 20k+ CNHs.
        const LIST_LIMIT = 100;
        const rawOffset = Number(body.offset) || 0;
        const safeOffset = Math.max(0, rawOffset);
        const rawSearch = String(body.search_query ?? "").trim();

        const COLS = `id, username, cpf, nome, plain_password, created_at, expires_at, is_active, status,
          (image_front  IS NOT NULL AND image_front  <> '') AS has_image_front,
          (image_back   IS NOT NULL AND image_back   <> '') AS has_image_back,
          (image_detail IS NOT NULL AND image_detail <> '') AS has_image_detail,
          (image_qrcode IS NOT NULL AND image_qrcode <> '') AS has_image_qrcode,
          veiculos`;

        let result;
        if (rawSearch) {
          const digitSearch = rawSearch.replace(/\D/g, "");
          result = await pool.query(
            `SELECT ${COLS} FROM cnh_users
             WHERE nome ILIKE $1
                OR cpf  ILIKE $1
                OR REPLACE(REPLACE(REPLACE(cpf,'.',''),'-',''),'/','') LIKE $2
             ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
            [`%${rawSearch}%`, `%${digitSearch || rawSearch}%`, LIST_LIMIT + 1, safeOffset]
          );
        } else {
          result = await pool.query(
            `SELECT ${COLS} FROM cnh_users ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
            [LIST_LIMIT + 1, safeOffset]
          );
        }

        const allRows = result.rows;
        const hasMore = allRows.length > LIST_LIMIT;
        res.json({ success: true, users: hasMore ? allRows.slice(0, LIST_LIMIT) : allRows, has_more: hasMore });
        return;
      }

      case "get_user": {
        // Retorna um único usuário COM imagens base64 completas (lazy load por card).
        const { user_id } = body;
        if (!user_id) { res.status(400).json({ success: false, error: "'user_id' é obrigatório" }); return; }
        const result = await pool.query(
          `SELECT id, image_front, image_back, image_detail, image_qrcode FROM cnh_users WHERE id = $1`,
          [user_id]
        );
        if (!result.rows.length) { res.json({ success: false, error: "Usuário não encontrado" }); return; }
        res.json({ success: true, user: result.rows[0] });
        return;
      }

      case "get_user_full": {
        // Retorna todos os campos de um usuário (para modal de edição). Sem imagens.
        const { user_id } = body;
        if (!user_id) { res.status(400).json({ success: false, error: "'user_id' é obrigatório" }); return; }
        const result = await pool.query(
          `SELECT id, username, nome, cpf, sexo, categoria, uf_emissao, data_validade,
                  data_emissao, registro, data_nascimento, local_emissao, filiacao_mae,
                  filiacao_pai, nacionalidade, localidade_nascimento, tipo_documento, numero_documento,
                  orgao_expedidor, uf_expedidor, numero_registro, numero_formulario_renach,
                  numero_formulario_cnh, primeira_habilitacao, municipio_expedidor,
                  quadro_observacoes_cnh, cursos_especializados, foto_condutor, numero_pgu, permissionario,
                  plain_password, created_at, expires_at, is_active, status, veiculos, webhook_url, qr_code_url
           FROM cnh_users WHERE id = $1`,
          [user_id]
        );
        if (!result.rows.length) { res.json({ success: false, error: "Usuário não encontrado" }); return; }
        res.json({ success: true, user: result.rows[0] });
        return;
      }

      case "export_backup": {
        res.json({ success: true, backup: await exportBackup() });
        return;
      }

      case "import_backup": {
        try {
          const result = await importBackup(body.backup);
          res.json({ success: true, ...result });
        } catch (error) {
          if (!(error instanceof BackupError)) req.log.error({ err: error }, "Falha na restauração");
          res.status(error instanceof BackupError ? 422 : 500).json({
            success: false,
            error: error instanceof BackupError ? error.message : "Falha ao importar. Nenhuma alteração foi salva.",
          });
        }
        return;
      }

      case "list_full": {
        // Versão completa COM imagens — usada apenas no backup. Pode ser lenta.
        const result = await pool.query(
          `SELECT id, username, nome, cpf, sexo, categoria, uf_emissao, data_validade,
                  data_emissao, registro, data_nascimento, local_emissao, filiacao_mae,
                  filiacao_pai, nacionalidade, localidade_nascimento, tipo_documento, numero_documento,
                  orgao_expedidor, uf_expedidor, numero_registro, numero_formulario_renach,
                  numero_formulario_cnh, primeira_habilitacao, municipio_expedidor,
                  quadro_observacoes_cnh, cursos_especializados, foto_condutor, numero_pgu, permissionario,
                  image_front, image_back, image_detail, image_qrcode, qr_code_url,
                  plain_password, created_at, expires_at, is_active, status, veiculos, webhook_url, pdf_base64
           FROM cnh_users ORDER BY created_at DESC`
        );
        res.json({ success: true, users: result.rows });
        return;
      }

      case "create": {
        const { cpf, nome, senha } = body;
        if (typeof cpf !== "string" || cleanCpf(cpf).length !== 11) throw new Error("CPF de 11 dígitos é obrigatório");
        if (!await limitCreation(req, res)) return;
        let pdf: string;
        let cropped: Awaited<ReturnType<typeof cropPdfBase64>>;
        try {
          pdf = validatedPdf(body.pdf_base64);
          const template = await pool.query("SELECT * FROM cnh_crop_template WHERE is_active=true ORDER BY created_at DESC LIMIT 1");
          cropped = await cropPdfBase64(pdf, template.rows[0] ?? null);
        } catch {
          res.status(422).json({ success: false, error: "Envie um PDF válido e processável. Nenhum login foi criado." });
          return;
        }
        const password = senha || generatePassword();
        const cpfFmt = formatCpf(cpf);
        const result = await insertCnh(
          `INSERT INTO cnh_users (username, password_hash, plain_password, nome, cpf, pdf_base64,
            image_front, image_back, image_detail, image_qrcode, expires_at, cursos_especializados)
           VALUES ($1, crypt($2, gen_salt('bf')), $2, $3, $1, $4, $5, $6, $7, $8, $9, $10::jsonb)
           RETURNING id`,
          [cpfFmt, password, nome || cpfFmt, pdf, cropped.image_front, cropped.image_back, cropped.image_detail,
            cropped.image_qrcode, isDemoCpf(cpfFmt) ? new Date(Date.now() + DEMO_DURATION_MS) : null,
            body.cursos_especializados === undefined ? null : JSON.stringify(body.cursos_especializados)], cpfFmt
        );
        res.json({ success: true, user_id: result.rows[0]?.id, cpf: cpfFmt, password });
        return;
      }

      case "update_password": {
        const { user_id, new_password } = body;
        const password = new_password || generatePassword();
        await pool.query(
          "UPDATE cnh_users SET password_hash = crypt($1, gen_salt('bf')), plain_password = $1, updated_at = now() WHERE id = $2",
          [password, user_id]
        );
        res.json({ success: true, password });
        return;
      }

      case "update_images": {
        const { user_id, image_front, image_back, image_detail, image_qrcode } = body;
        await pool.query(
          "UPDATE cnh_users SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, updated_at=now() WHERE id=$5",
          [image_front, image_back, image_detail, image_qrcode, user_id]
        );
        res.json({ success: true });
        return;
      }

      case "repair_invalid_crops": {
        const tmplResult = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        const tmpl = tmplResult.rows?.[0] as Partial<CropTemplate> | undefined;
        if (!tmpl) throw new Error("Nenhuma matriz de recorte ativa foi encontrada.");

        // A consulta por tamanho é apenas uma pré-seleção barata. A decisão de
        // reparar usa dimensões reais, porque JPEGs e QRs válidos podem variar
        // bastante de tamanho em bytes.
        const broadCandidates = await pool.query(
          `SELECT id, pdf_base64, image_front, image_back, image_detail, image_qrcode
             FROM cnh_users
            WHERE length(image_front) > 140000
               OR length(image_back) > 80000
               OR length(image_detail) > 85000
               OR length(image_qrcode) > 80000
            ORDER BY updated_at DESC`
        );
        const candidates = broadCandidates.rows.filter((row) => containsFullPdfPage(row));

        const results: Array<{ id: string; success: boolean; error?: string }> = [];
        let skippedWithoutPdf = 0;

        for (const row of candidates) {
          if (!row.pdf_base64) {
            skippedWithoutPdf++;
            results.push({ id: row.id, success: false, error: "PDF original indisponível; imagens preservadas" });
            continue;
          }
          try {
            const cropped = await cropPdfBase64(row.pdf_base64, tmpl);
            await pool.query(
              `UPDATE cnh_users
                  SET image_front=$1, image_back=$2, image_detail=$3, image_qrcode=$4, updated_at=now()
                WHERE id=$5`,
              [cropped.image_front, cropped.image_back, cropped.image_detail, cropped.image_qrcode, row.id]
            );
            results.push({ id: row.id, success: true });
          } catch (err) {
            results.push({ id: row.id, success: false, error: (err as Error).message });
          }
        }

        const repaired = results.filter((result) => result.success).length;
        res.json({
          success: true,
          inspected: broadCandidates.rows.length,
          candidates: candidates.length,
          repaired,
          skipped_without_pdf: skippedWithoutPdf,
          failed: results.length - repaired - skippedWithoutPdf,
          results,
        });
        return;
      }

      case "update_user": {
        const { user_id, updates } = body;
        const safeUpdates = { ...updates };
        delete safeUpdates.password_hash;
        delete safeUpdates.id;
        if (Object.keys(safeUpdates).some(k => !/^[a-z_]+$/.test(k))) { res.status(400).json({ success: false, error: "Campo inválido." }); return; }
        if (Object.hasOwn(safeUpdates, "cursos_especializados")) safeUpdates.cursos_especializados = JSON.stringify(safeUpdates.cursos_especializados);
        safeUpdates.updated_at = new Date().toISOString();
        const keys = Object.keys(safeUpdates);
        if (!keys.length) {
          res.json({ success: true });
          return;
        }
        const setClauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(", ");
        const vals = keys.map((k) => safeUpdates[k]);
        await pool.query(
          `UPDATE cnh_users SET ${setClauses} WHERE id = $${keys.length + 1}`,
          [...vals, user_id]
        );
        res.json({ success: true });
        return;
      }

      case "renew": {
        const { user_id, days } = body;
        const renewDays = Number.isFinite(Number(days)) && Number(days) > 0 ? Number(days) : 60;
        const newExpiresAt = new Date(Date.now() + renewDays * 86400000).toISOString();
        await pool.query(
          "UPDATE cnh_users SET expires_at=$1, is_active=true, status='active', updated_at=now() WHERE id=$2",
          [newExpiresAt, user_id]
        );
        res.json({ success: true, expires_at: newExpiresAt });
        return;
      }

      case "delete": {
        const { user_id } = body;
        await pool.query("DELETE FROM cnh_users WHERE id = $1", [user_id]);
        res.json({ success: true });
        return;
      }

      case "get_crop_template": {
        const result = await pool.query(
          "SELECT * FROM cnh_crop_template WHERE is_active = true ORDER BY created_at DESC LIMIT 1"
        );
        res.json({ success: true, template: result.rows?.[0] ?? null });
        return;
      }

      case "save_crop_template": {
        const { front_x, front_y, front_w, front_h, back_x, back_y, back_w, back_h,
                detail_x, detail_y, detail_w, detail_h, qr_x, qr_y, qr_w, qr_h } = body;
        await pool.query("UPDATE cnh_crop_template SET is_active = false WHERE is_active = true");
        const result = await pool.query(
          `INSERT INTO cnh_crop_template (name, is_active, front_x, front_y, front_w, front_h,
            back_x, back_y, back_w, back_h, detail_x, detail_y, detail_w, detail_h,
            qr_x, qr_y, qr_w, qr_h)
           VALUES ('custom', true, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           RETURNING *`,
          [front_x ?? 0, front_y, front_w ?? 100, front_h,
           back_x ?? 0, back_y, back_w ?? 100, back_h,
           detail_x ?? 0, detail_y, detail_w ?? 100, detail_h,
           qr_x ?? 0, qr_y ?? 0, qr_w ?? 100, qr_h ?? 100]
        );
        res.json({ success: true, template: result.rows[0] });
        return;
      }

      case "update_admin_password": {
        const { old_password, new_password } = body;
        const valid = await verifyAdmin(admin_username, old_password);
        if (!valid) throw new Error("Senha atual incorreta");
        if (typeof new_password !== "string" || new_password.length < 12 || new_password.length > 72) throw new Error("Senha deve ter entre 12 e 72 caracteres.");
        await pool.query(
          "UPDATE admin_users SET password_hash = crypt($1, gen_salt('bf')) WHERE username = $2",
          [new_password, admin_username]
        );
        res.json({ success: true, token: await issueAdminSession(admin_username) });
        return;
      }

      case "update_admin_pin": {
        const { new_pin } = body;
        if (!/^\d{4,6}$/.test(String(new_pin))) throw new Error("PIN deve ter de 4 a 6 dígitos.");
        await pool.query(
          "UPDATE admin_users SET has_pin = true, pin_hash = crypt($1, gen_salt('bf')) WHERE username = $2",
          [String(new_pin), admin_username]
        );
        res.json({ success: true, token: await issueAdminSession(admin_username) });
        return;
      }

      case "list_api_keys": {
        res.setHeader("Cache-Control", "no-store");
        res.json({ success: true, api_keys: await listApiKeys() });
        return;
      }
      case "create_api_key": {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 80) {
          res.status(400).json({ success: false, error: "Informe um nome de 1 a 80 caracteres." });
          return;
        }
        res.setHeader("Cache-Control", "no-store");
        res.status(201).json({ success: true, ...await createApiKey(name, admin_username) });
        return;
      }
      case "revoke_api_key": {
        if (typeof body.key_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.key_id)) {
          res.status(400).json({ success: false, error: "Identificador da chave inválido." });
          return;
        }
        const key = await revokeApiKey(body.key_id);
        if (!key) {
          res.status(404).json({ success: false, error: "Chave não encontrada." });
          return;
        }
        res.json({ success: true, api_key: key });
        return;
      }

      case "security_logs": {
        const before = typeof body.before === "string" && /^\d+$/.test(body.before) ? body.before : "9223372036854775807";
        const logs = await pool.query("SELECT id::text, created_at, metadata FROM security_audit WHERE id < $1 ORDER BY id DESC LIMIT 100", [before]);
        res.json({ success: true, logs: logs.rows, retention_days: 90, next_before: logs.rows.at(-1)?.id ?? null });
        return;
      }

      case "list_veiculos": {
        const { user_id } = body;
        const result = await pool.query(
          "SELECT id, veiculos FROM cnh_users WHERE id = $1",
          [user_id]
        );
        const vehicles = Array.isArray(result.rows?.[0]?.veiculos) ? result.rows[0].veiculos : [];
        res.json({ success: true, veiculos: serializeVehiclesForClient(String(result.rows?.[0]?.id || user_id), vehicles) });
        return;
      }

      case "add_veiculo": {
        const { user_id, veiculo } = body;
        const userRow = await pool.query(
          "SELECT id, cpf, username, veiculos FROM cnh_users WHERE id = $1",
          [user_id]
        );
        if (!userRow.rows?.length) throw new Error("CNH não encontrada");
        const row = userRow.rows[0];
        const atuais: unknown[] = Array.isArray(row.veiculos) ? row.veiculos : [];
        const id = String(veiculo?.id || Math.random().toString(36).slice(2));
        const novo = normalizeVehicle(veiculo, {}, id);
        const merged = [...atuais];
        const idx = merged.findIndex((v: unknown) => (v as Record<string, unknown>)?.id === id ||
          ((v as Record<string, unknown>)?.placa && (v as Record<string, unknown>)?.placa === veiculo?.placa));
        if (idx >= 0) (merged[idx] as Record<string, unknown>) = normalizeVehicle(
          novo,
          merged[idx] as Record<string, any>,
          String((merged[idx] as Record<string, any>)?.id || id),
        );
        else merged.push(novo);
        await pool.query("UPDATE cnh_users SET veiculos=$1, updated_at=now() WHERE id=$2", [JSON.stringify(merged), user_id]);
        res.json({ success: true, veiculos: serializeVehiclesForClient(String(user_id), merged) });
        return;
      }

      case "update_veiculo": {
        const { user_id, veiculo_id, veiculo } = body;
        if (!user_id || !veiculo_id || !veiculo || typeof veiculo !== "object" || Array.isArray(veiculo)) {
          res.status(400).json({ success: false, error: "user_id, veiculo_id e veiculo são obrigatórios." });
          return;
        }
        const userRow = await pool.query("SELECT veiculos FROM cnh_users WHERE id = $1", [user_id]);
        if (!userRow.rows?.length) { res.status(404).json({ success: false, error: "CNH não encontrada." }); return; }
        const atuais: Record<string, any>[] = Array.isArray(userRow.rows[0].veiculos) ? userRow.rows[0].veiculos : [];
        const idx = findVehicleIndex(atuais, veiculo_id);
        if (idx < 0 || idx >= atuais.length) {
          res.status(404).json({ success: false, error: "Veículo não encontrado." });
          return;
        }
        atuais[idx] = normalizeVehicle(veiculo, atuais[idx], String(veiculo_id));
        await pool.query("UPDATE cnh_users SET veiculos=$1::jsonb, updated_at=now() WHERE id=$2", [JSON.stringify(atuais), user_id]);
        res.json({ success: true, veiculos: serializeVehiclesForClient(String(user_id), atuais) });
        return;
      }

      case "delete_veiculo": {
        const { user_id, veiculo_id } = body;
        const userRow = await pool.query("SELECT veiculos FROM cnh_users WHERE id = $1", [user_id]);
        const atuais: unknown[] = Array.isArray(userRow.rows?.[0]?.veiculos) ? userRow.rows[0].veiculos : [];
        const idx = findVehicleIndex(atuais as Record<string, any>[], veiculo_id);
        if (idx < 0 || idx >= atuais.length) {
          res.status(404).json({ success: false, error: "Veículo não encontrado." });
          return;
        }
        const filtered = atuais.filter((_, index) => index !== idx);
        await pool.query("UPDATE cnh_users SET veiculos=$1, updated_at=now() WHERE id=$2", [JSON.stringify(filtered), user_id]);
        res.json({ success: true, veiculos: serializeVehiclesForClient(String(user_id), filtered) });
        return;
      }

      default:
        res.status(400).json({ success: false, error: "Ação inválida" });
    }
  } catch (err: unknown) {
    req.log.error({ err }, "admin-api error");
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

export default router;
