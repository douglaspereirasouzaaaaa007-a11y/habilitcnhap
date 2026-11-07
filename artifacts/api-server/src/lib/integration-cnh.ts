import { pool } from "@workspace/db";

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
