import { pool } from "@workspace/db";

type ResetStore = Pick<typeof pool, "connect">;
type ResetEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Owner-authorized recovery, armed explicitly in production configuration.
 * A persistent receipt prevents future restarts from reverting password changes.
 * No public recovery endpoint and no plaintext passwords in logs or receipts.
 */
export async function applyAdminPasswordReset(
  store: ResetStore = pool,
  env: ResetEnvironment = process.env,
): Promise<"disabled" | "applied" | "already_applied"> {
  const requestId = env.ADMIN_PASSWORD_RESET_ID;
  if (env.NODE_ENV !== "production" || !requestId) return "disabled";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error("ADMIN_PASSWORD_RESET_ID deve ser um UUID válido.");
  }
  const client = await store.connect();
  try {
    await client.query("BEGIN");
    const account = await client.query(
      "SELECT id, password_reset_request_id FROM admin_users WHERE username=$1 FOR UPDATE",
      ["admin"],
    );
    if (account.rowCount !== 1) throw new Error("Conta administrativa não encontrada; redefinição cancelada.");
    if (account.rows[0].password_reset_request_id === requestId.toLowerCase()) {
      await client.query("COMMIT");
      return "already_applied";
    }
    const password = env.ADMIN_RESET_PASSWORD;
    if (!password || Buffer.byteLength(password, "utf8") < 12 || Buffer.byteLength(password, "utf8") > 72) {
      throw new Error("Configure ADMIN_RESET_PASSWORD em produção com 12 a 72 bytes.");
    }
    await client.query(
      `UPDATE admin_users SET password_hash=crypt($1, gen_salt('bf')),
         password_reset_request_id=$2, updated_at=now() WHERE id=$3`,
      [password, requestId.toLowerCase(), account.rows[0].id],
    );
    const verification = await client.query(
      "SELECT password_hash=crypt($1,password_hash) AS matches FROM admin_users WHERE id=$2",
      [password, account.rows[0].id],
    );
    if (verification.rows[0]?.matches !== true) throw new Error("A conferência da senha falhou; redefinição cancelada.");
    await client.query(
      `INSERT INTO security_audit (request_id, metadata) VALUES ($1, $2::jsonb)`,
      [requestId, JSON.stringify({
        action: "admin_password_reset", actor: "system:owner-authorized-recovery",
        username: "admin", outcome: "completed",
      })],
    );
    await client.query("COMMIT");
    return "applied";
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    // Never propagate database/driver errors that could contain credentials.
    throw new Error("Redefinição administrativa não concluída. Confira a configuração de recuperação em produção; nenhuma alteração foi confirmada.");
  } finally { client.release(); }
}
