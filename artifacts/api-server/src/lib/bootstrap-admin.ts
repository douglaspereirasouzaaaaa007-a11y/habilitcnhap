import { pool } from "@workspace/db";
import { logger } from "./logger";

// Only initializes a new database. Never resets an existing administrator.
export async function bootstrapAdmin(): Promise<void> {
  const existing = await pool.query("SELECT 1 FROM admin_users LIMIT 1");
  if (existing.rowCount) return;
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (!password) {
    logger.warn("Banco novo sem administrador. Configure ADMIN_INITIAL_PASSWORD e reinicie a API.");
    return;
  }
  if (Buffer.byteLength(password, "utf8") < 12 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("ADMIN_INITIAL_PASSWORD deve ter entre 12 e 72 bytes.");
  }
  await pool.query(
    `INSERT INTO admin_users (username, password_hash)
     VALUES ('admin', crypt($1, gen_salt('bf'))) ON CONFLICT (username) DO NOTHING`,
    [password],
  );
  logger.info("Administrador inicial criado. Usuário: admin. Altere a senha nas configurações.");
}
