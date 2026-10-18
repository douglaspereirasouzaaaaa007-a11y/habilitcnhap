import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { pool } from "@workspace/db";
import { logger } from "./logger";

export function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

export function constantEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

type AdminSession = { sub: string; username: string; version: string; purpose: "admin" | "pin"; exp: number; nonce: string };

function signingSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET deve ter pelo menos 32 caracteres");
  return secret;
}

export async function issueAdminSession(username: string, purpose: AdminSession["purpose"] = "admin"): Promise<string> {
  const result = await pool.query("SELECT id, username, password_hash, pin_hash FROM admin_users WHERE username=$1", [username]);
  const row = result.rows[0];
  if (!row) throw new Error("Administrador não encontrado");
  const payload: AdminSession = {
    sub: row.id, username: row.username,
    version: fingerprint(`${row.password_hash}:${row.pin_hash ?? ""}`),
    purpose, exp: Math.floor(Date.now() / 1000) + (purpose === "pin" ? 300 : 28800), nonce: randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `adm1.${encoded}.${createHmac("sha256", signingSecret()).update(encoded).digest("base64url")}`;
}

export async function readAdminSession(token: unknown, purpose: AdminSession["purpose"] = "admin"): Promise<AdminSession | null> {
  if (typeof token !== "string" || token.length > 2048) return null;
  const [prefix, encoded, signature, extra] = token.split(".");
  if (prefix !== "adm1" || !encoded || !signature || extra) return null;
  const expected = createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
  if (!constantEqual(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString()) as AdminSession;
    if (payload.purpose !== purpose || !Number.isFinite(payload.exp) || payload.exp <= Date.now() / 1000) return null;
    const result = await pool.query("SELECT username, password_hash, pin_hash FROM admin_users WHERE id=$1", [payload.sub]);
    const row = result.rows[0];
    if (!row || row.username !== payload.username ||
      payload.version !== fingerprint(`${row.password_hash}:${row.pin_hash ?? ""}`)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await readAdminSession(req.get("x-admin-token"));
    if (!session) {
      res.status(401).json({ success: false, error: "Sessão administrativa inválida ou expirada. Faça login novamente." });
      return;
    }
    res.locals.auditActor = `admin:${session.sub}`;
    res.locals.adminUsername = session.username;
    next();
  } catch {
    res.status(503).json({ success: false, error: "Autenticação temporariamente indisponível" });
  }
}

export function validatedPdf(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("PDF da CNH é obrigatório; nenhum login foi criado.");
  const encoded = value.replace(/^data:application\/pdf;base64,/i, "").replace(/\s/g, "");
  if (encoded.length > Math.ceil(20 * 1024 * 1024 * 4 / 3)) throw new Error("PDF excede o limite de 20 MB.");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 === 1) throw new Error("PDF base64 inválido.");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 16 || bytes.subarray(0, 5).toString() !== "%PDF-" ||
    !bytes.subarray(-2048).includes(Buffer.from("%%EOF"))) throw new Error("Arquivo não é um PDF válido.");
  return bytes.toString("base64");
}

function metadata(req: Request) {
  const clip = (value: string | undefined, n = 512) => (value ?? "").replace(/[\r\n\0]/g, "").slice(0, n);
  const forwarded = clip(req.get("x-forwarded-for"));
  return {
    peer_ip: req.socket.remoteAddress ?? "",
    reported_ip: clip(forwarded.split(",")[0]?.trim() || req.socket.remoteAddress, 80),
    forwarded_for: forwarded,
    // Origin and referer can be forged. Never keep a referer query (may contain credentials).
    origin: clip(req.get("origin")),
    referer: clip(req.get("referer")?.split(/[?#]/)[0]),
    user_agent: clip(req.get("user-agent")),
  };
}

export function rateClient(req: Request): string {
  return fingerprint(metadata(req).reported_ip);
}

// Atomic shared counters: survive restarts and apply across autoscale instances.
export async function rateLimit(req: Request, res: Response, scope: string, subject: string, limit: number, seconds: number): Promise<boolean> {
  try {
    const result = await pool.query(
      `INSERT INTO security_rate_limits (key, window_start, count)
       VALUES ($1, to_timestamp(floor(extract(epoch FROM now()) / $2) * $2), 1)
       ON CONFLICT (key, window_start) DO UPDATE SET count = security_rate_limits.count + 1
       RETURNING count`,
      [`${scope}:${fingerprint(subject)}`, seconds]
    );
    if (Number(result.rows[0].count) <= limit) return true;
    res.locals.auditOutcome = "rate_limited";
    res.setHeader("Retry-After", String(seconds));
    res.status(429).json({ success: false, error: "Limite de solicitações atingido. Aguarde antes de tentar novamente." });
  } catch (err) {
    req.log.error({ err, scope }, "security rate limiter unavailable");
    res.locals.auditOutcome = "security_unavailable";
    res.status(503).json({ success: false, error: "Proteção de segurança temporariamente indisponível. Tente novamente." });
  }
  return false;
}

export function auditRequests(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith("/api")) { next(); return; }
  const start = Date.now();
  const requestId = randomUUID();
  const meta = metadata(req);
  const apiKey = req.get("x-api-token");
  const adminKey = req.get("x-admin-token");
  const keyId = apiKey ? `integration:${fingerprint(apiKey)}` : adminKey ? `admin-session:${fingerprint(adminKey)}` : null;
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body?.success === false) res.locals.auditOutcome ??= "failed";
    if (body?.success === true && req.path === "/api/fn/user-login" && body?.user?.id) {
      res.locals.auditActor = `user:${body.user.id}`;
    }
    return originalJson(body);
  };
  let recorded = false;
  const record = (aborted = false) => {
    if (recorded) return;
    recorded = true;
    const entry = {
      request_id: requestId, ...meta,
      method: req.method, route: req.path.slice(0, 300),
      action: typeof req.body?.action === "string" ? req.body.action.slice(0, 80) : null,
      actor: res.locals.auditActor ?? "anonymous", key_id: keyId,
      status: aborted ? 499 : res.statusCode,
      outcome: aborted ? "aborted" : res.locals.auditOutcome ?? (res.statusCode >= 400 ? "rejected" : "completed"),
      duration_ms: Date.now() - start,
    };
    req.log.info({ audit: entry }, "security_audit");
    pool.query(
      `INSERT INTO security_audit (request_id, metadata) VALUES ($1, $2::jsonb)`,
      [requestId, JSON.stringify(entry)]
    ).catch((err) => logger.error({ err, request_id: requestId }, "AUDIT_PERSISTENCE_FAILED: registro disponível no log do servidor"));
  };
  res.once("finish", () => record());
  res.once("close", () => record(!res.writableFinished));
  next();
}

export async function initializeSecurity(): Promise<void> {
  signingSecret(); // Fail closed at startup instead of running without session protection.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS security_rate_limits (
      key text NOT NULL, window_start timestamptz NOT NULL, count integer NOT NULL,
      PRIMARY KEY (key, window_start)
    );
    CREATE TABLE IF NOT EXISTS security_audit (
      id bigserial PRIMARY KEY, request_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), metadata jsonb NOT NULL
    );
    CREATE INDEX IF NOT EXISTS security_audit_created_idx ON security_audit(created_at DESC);
    CREATE OR REPLACE FUNCTION enforce_new_cnh_pdf() RETURNS trigger AS $$
    BEGIN
      IF coalesce(NEW.pdf_base64, '') = '' OR coalesce(NEW.image_front, '') = ''
         OR coalesce(NEW.image_back, '') = '' OR coalesce(NEW.image_detail, '') = ''
         OR coalesce(NEW.image_qrcode, '') = '' THEN
        RAISE EXCEPTION 'Novo cadastro exige PDF e quatro recortes processados';
      END IF;
      RETURN NEW;
    END; $$ LANGUAGE plpgsql;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='require_pdf_for_new_cnh') THEN
        CREATE TRIGGER require_pdf_for_new_cnh BEFORE INSERT ON cnh_users
        FOR EACH ROW EXECUTE FUNCTION enforce_new_cnh_pdf();
      END IF;
    END $$;
  `);
  const cleanup = () => pool.query(`
    DELETE FROM security_rate_limits WHERE window_start < now() - interval '2 days';
    DELETE FROM security_audit WHERE id IN (
      SELECT id FROM security_audit WHERE created_at < now() - interval '90 days' LIMIT 10000
    );
  `).catch((err) => logger.error({ err }, "Security retention cleanup failed"));
  await cleanup();
  setInterval(cleanup, 3600000).unref();
}
