import { pool, driverTextFields, cropFields } from "@workspace/db";
import { validatedPdf } from "./security";
import { cropPdfBase64 } from "./pdfCrop";

const jsonFields = ["cursos_especializados", "veiculos", "historico_emissoes", "bloqueios_ativos", "pid", "habilitacao_estrangeira"];
export const imageFields = ["image_front", "image_back", "image_detail", "image_qrcode"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row = Record<string, any>;

export class BackupError extends Error {}

function record(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function dateValue(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new BackupError(`${label}: data inválida.`);
  return new Date(value).toISOString();
}

export function validateBackup(value: unknown, snapshot = false): { users: Row[]; template: Row | null } {
  if (!record(value) || (!Array.isArray(value.users) && !record(value.crop_template))) {
    throw new BackupError("Arquivo inválido: informe usuários ou uma matriz de recorte.");
  }
  if (value.version !== undefined && ![1, 2, 3, 4].includes(value.version)) {
    throw new BackupError("Versão de backup não suportada.");
  }
  if (value.users !== undefined && !Array.isArray(value.users)) throw new BackupError("A lista de usuários é inválida.");
  if (value.total_users !== undefined && value.total_users !== (value.users ?? []).length) {
    throw new BackupError("Backup incompleto: a quantidade de cadastros não corresponde ao arquivo.");
  }
  let template: Row | null = null;
  if (value.crop_template !== undefined && value.crop_template !== null) {
    if (!record(value.crop_template)) throw new BackupError("Matriz inválida.");
    template = {};
    for (const field of cropFields) {
      const n = value.crop_template[field];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100 ||
        ((field.endsWith("_w") || field.endsWith("_h")) && n === 0)) {
        throw new BackupError(`Matriz inválida: ${field} deve ser uma porcentagem válida.`);
      }
      template[field] = n;
    }
  }
  const users = (value.users ?? []).map((u: unknown, index: number) => {
    const label = `Cadastro ${index + 1}`;
    if (!record(u)) throw new BackupError(`${label}: registro inválido.`);
    const cpf = typeof u.cpf === "string" ? u.cpf.replace(/\D/g, "") : "";
    if (!snapshot && cpf.length !== 11) throw new BackupError(`${label}: CPF deve conter 11 dígitos.`);
    const row: Row = {};
    for (const field of driverTextFields) {
      if (u[field] === undefined) continue;
      if (u[field] !== null && typeof u[field] !== "string") throw new BackupError(`${label}: ${field} deve ser texto.`);
      row[field] = u[field];
    }
    row.cpf = snapshot ? (u.cpf ?? null) : `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
    row.username = u.username ?? row.cpf;
    if (typeof row.username !== "string" || !row.username.trim()) throw new BackupError(`${label}: login inválido.`);
    row.nome ??= row.cpf;
    if (u.id !== undefined) {
      if (typeof u.id !== "string" || !uuidPattern.test(u.id)) throw new BackupError(`${label}: identificador inválido.`);
      row.id = u.id;
    }
    // Preserve existing hashes without inventing or resetting user passwords.
    if (u.password_hash !== undefined && u.password_hash !== null) {
      if (typeof u.password_hash !== "string" || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(u.password_hash)) {
        throw new BackupError(`${label}: hash de senha inválido.`);
      }
      row.password_hash = u.password_hash;
    }
    if (!row.password_hash && (typeof row.plain_password !== "string" || !row.plain_password)) {
      throw new BackupError(`${label}: backup sem senha; não é possível restaurar o acesso.`);
    }
    if (!row.password_hash && Buffer.byteLength(row.plain_password, "utf8") > 72) throw new BackupError(`${label}: senha inválida.`);
    for (const field of jsonFields) {
      if (u[field] === undefined) continue;
      if (u[field] !== null && !record(u[field]) && !Array.isArray(u[field])) throw new BackupError(`${label}: ${field} inválido.`);
      if (field !== "cursos_especializados" && !Array.isArray(u[field])) throw new BackupError(`${label}: ${field} deve ser uma lista.`);
      row[field] = u[field];
    }
    row.expires_at = dateValue(u.expires_at, `${label}, validade`);
    if (u.created_at) row.created_at = dateValue(u.created_at, `${label}, criação`);
    if (u.updated_at) row.updated_at = dateValue(u.updated_at, `${label}, atualização`);
    if (u.is_active !== undefined && typeof u.is_active !== "boolean") throw new BackupError(`${label}: situação inválida.`);
    row.is_active = u.is_active ?? true;
    if (u.status !== undefined && !["active", "expired", "deactivated"].includes(u.status)) throw new BackupError(`${label}: status inválido.`);
    row.status = u.status ?? "active";
    // Version 5 faithfully preserves existing incomplete/legacy records too.
    // It does not generate missing documents or silently drop these accounts.
    try { row.pdf_base64 = snapshot ? (u.pdf_base64 ?? null) : validatedPdf(u.pdf_base64); }
    catch { throw new BackupError(`${label}: o backup precisa conter o PDF original válido.`); }
    return row;
  });
  return { users, template };
}

export async function exportBackup(): Promise<Row> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const users = await client.query("SELECT * FROM cnh_users ORDER BY created_at, id");
    const template = await client.query("SELECT * FROM cnh_crop_template WHERE is_active=true ORDER BY created_at DESC LIMIT 1");
    await client.query("COMMIT");
    return {
      version: 4, exported_at: new Date().toISOString(),
      users: users.rows, crop_template: template.rows[0] ?? null,
      total_users: users.rows.length,
      users_with_images: users.rows.filter((u) => imageFields.every((field) => !!u[field])).length,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function importBackup(value: unknown): Promise<{ imported: number; skipped: number; template_restored: boolean }> {
  const backup = validateBackup(value);
  // All validation and potentially expensive PDF work happens before any write.
  // Older backups without the four images can be recovered from their original PDF.
  for (let i = 0; i < backup.users.length; i++) {
    const row = backup.users[i];
    if (!imageFields.every((field) => typeof row[field] === "string" && row[field].length > 0)) {
      try { Object.assign(row, await cropPdfBase64(row.pdf_base64, backup.template)); }
      catch { throw new BackupError(`Cadastro ${i + 1}: não foi possível recuperar as imagens do PDF. Nada foi importado.`); }
    }
  }
  return restoreBackupRows(backup.users, backup.template);
}

// Accept an on-disk iterator too: large backups must not accumulate in memory.
export async function restoreBackupRows(
  users: Iterable<Row> | AsyncIterable<Row>, template: Row | null,
): Promise<{ imported: number; skipped: number; template_restored: boolean }> {
  const client = await pool.connect();
  let imported = 0, skipped = 0;
  try {
    await client.query("BEGIN");
    // Serialize restoration and protect duplicate checks against concurrent writes.
    await client.query("LOCK TABLE cnh_users, cnh_crop_template IN SHARE ROW EXCLUSIVE MODE");
    const guard = (await client.query(
      "SELECT tgenabled FROM pg_trigger WHERE tgrelid='cnh_users'::regclass AND tgname='require_pdf_for_new_cnh' AND NOT tgisinternal",
    )).rows[0]?.tgenabled;
    let legacyGuardPaused = false;
    for await (const row of users) {
      const existing = await client.query(
        "SELECT id FROM cnh_users WHERE ($1 <> '' AND regexp_replace(cpf, '[^0-9]', '', 'g')=$1) OR username=$2",
        [(row.cpf ?? "").replace(/\D/g, ""), row.username],
      );
      if (existing.rowCount) { skipped++; continue; }
      if (!legacyGuardPaused && (guard === "O" || guard === "A") &&
        (!row.pdf_base64 || imageFields.some((field) => !row[field]))) {
        // Restoring a validated legacy snapshot is not creating a new document.
        // Pause ONLY this insertion guard, under a transaction-exclusive table
        // lock. Other sessions cannot insert while it is paused. Restore its
        // exact mode before commit; rollback restores it automatically on error.
        // Constraints and all other triggers remain active. No fabricated PDFs.
        await client.query("ALTER TABLE cnh_users DISABLE TRIGGER require_pdf_for_new_cnh");
        legacyGuardPaused = true;
      }
      const keys = Object.keys(row);
      const values = keys.map((key) => jsonFields.includes(key) && row[key] !== null ? JSON.stringify(row[key]) : row[key]);
      // Keys originate exclusively from the allowlist in validateBackup.
      const placeholders = keys.map((_, i) => `$${i + 1}`);
      if (!row.password_hash) {
        keys.push("password_hash");
        placeholders.push(`crypt($${values.length + 1}, gen_salt('bf'))`);
        values.push(row.plain_password);
      }
      await client.query(`INSERT INTO cnh_users (${keys.map((k) => `"${k}"`).join(",")}) VALUES (${placeholders.join(",")})`, values);
      imported++;
    }
    if (legacyGuardPaused) await client.query(
      guard === "A"
        ? "ALTER TABLE cnh_users ENABLE ALWAYS TRIGGER require_pdf_for_new_cnh"
        : "ALTER TABLE cnh_users ENABLE TRIGGER require_pdf_for_new_cnh",
    );
    if (template) {
      await client.query("UPDATE cnh_crop_template SET is_active=false WHERE is_active=true");
      await client.query(
        `INSERT INTO cnh_crop_template (name, ${cropFields.join(",")}) VALUES ('restaurado', ${cropFields.map((_, i) => `$${i + 1}`).join(",")})`,
        cropFields.map((key) => template[key]),
      );
    }
    await client.query("COMMIT");
    return { imported, skipped, template_restored: !!template };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof BackupError) throw error;
    throw new BackupError("Não foi possível restaurar o backup. Nenhuma alteração foi salva. Verifique conflitos de identificadores e o arquivo.");
  } finally { client.release(); }
}
