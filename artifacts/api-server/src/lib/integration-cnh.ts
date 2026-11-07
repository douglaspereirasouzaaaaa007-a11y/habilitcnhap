import { pool } from "@workspace/db";

export function integrationPhoto(value: unknown, origin: string): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const photo = value.trim();
  if (/^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(photo)) return photo;
  try {
    if (/^https?:\/\//i.test(photo) || photo.startsWith("/api/storage/")) {
      const url = new URL(photo, origin);
      return ["https:", "http:"].includes(url.protocol) ? url.href : null;
    }
  } catch { return null; }
  const base64 = photo.replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const prefix = Buffer.from(base64.slice(0, 32), "base64");
  const mime = prefix.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "png"
    : prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255 ? "jpeg"
      : /^GIF8[79]a/.test(prefix.toString("ascii", 0, 6)) ? "gif"
        : prefix.toString("ascii", 0, 4) === "RIFF" && prefix.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  return mime ? `data:image/${mime};base64,${base64}` : null;
}

// Authenticated integration lookup: explicitly returns the recoverable login
// password, never its hash or document bytes. No remote photo requests.
export async function lookupIntegrationCpf(cpf: string, origin: string) {
  const digits = cpf.replace(/\D/g, "");
  const formatted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  const result = await pool.query(
    `SELECT id,username,plain_password,nome,foto_condutor,categoria,created_at,expires_at,is_active,status
     FROM cnh_users
     WHERE regexp_replace(cpf, '[^0-9]', '', 'g')=$1 OR username=ANY($2::text[])
     ORDER BY (is_active=true AND status='active' AND (expires_at IS NULL OR expires_at>now())) DESC,
              (is_active=true AND status='active') DESC, (username=$3) DESC, created_at DESC,id DESC LIMIT 1`,
    [digits, [digits, formatted], formatted],
  );
  const row = result.rows[0];
  if (!row) return { success: true, exists: false, cpf: formatted, login_disponivel: false };
  const remaining = row.expires_at === null ? null : new Date(row.expires_at).getTime() - Date.now();
  const expired = remaining !== null && remaining <= 0;
  const status = row.is_active === false || row.status === "deactivated" ? "deactivated"
    : expired ? "expired" : row.status;
  const password = typeof row.plain_password === "string" && row.plain_password.length > 0 ? row.plain_password : null;
  return {
    success: true, exists: true, user_id: row.id, login: row.username,
    password, password_available: password !== null,
    nome: row.nome ?? null, cpf: formatted, foto_condutor: integrationPhoto(row.foto_condutor, origin),
    categoria: row.categoria ?? null,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : null,
    expires_at: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    is_active: row.is_active, status, login_disponivel: row.is_active && status === "active",
    dias_restantes: remaining === null ? null : Math.max(0, Math.ceil(remaining / 86400000)),
  };
}

/**
 * CPF replacement for authenticated integration requests only.
 * PDF rendering/validation must finish before calling this function.
 * The supplied INSERT must include ON CONFLICT(username) DO UPDATE.
 */
export async function upsertIntegrationCnh(sql: string, values: unknown[], cpf: string) {
  const digits = cpf.replace(/\D/g, "");
  if (digits.length !== 11) throw new Error("CPF de 11 dígitos é obrigatório.");
  const formatted = `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Same key as administrative creation; PostgreSQL locks span replicas.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [formatted]);
    const existing = await client.query(
      `SELECT id FROM cnh_users
       WHERE regexp_replace(cpf, '[^0-9]', '', 'g')=$1 OR username=ANY($2::text[])
       ORDER BY (username=$3) DESC, created_at DESC, id DESC FOR UPDATE`,
      [digits, [digits, formatted], formatted],
    );
    const target = existing.rows[0]?.id;
    if (target) {
      // Keep the stable ID and related history, including formerly inactive,
      // expired, numeric-CPF or incomplete legacy registrations.
      await client.query("UPDATE cnh_users SET username=$1 WHERE id=$2", [formatted, target]);
    }
    const result = await client.query(sql, values);
    const id = result.rows[0]?.id;
    if (!id) throw new Error("A gravação não confirmou o cadastro.");
    const obsolete = existing.rows.filter((row) => row.id !== id).map((row) => row.id);
    if (obsolete.length) await client.query(
      "UPDATE cnh_users SET is_active=false,status='deactivated',updated_at=now() WHERE id=ANY($1::uuid[])",
      [obsolete],
    );
    await client.query("COMMIT");
    return { ...result, replaced: !!target };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
