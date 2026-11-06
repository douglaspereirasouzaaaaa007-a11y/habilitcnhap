import { createHash, randomBytes } from "node:crypto";
import { pool } from "@workspace/db";

const publicColumns = "id, name, prefix, created_by, created_at, last_used_at, revoked_at";
export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export async function createApiKey(name: string, owner: string) {
  const key = `cnh_live_${randomBytes(32).toString("hex")}`;
  const result = await pool.query(
    `INSERT INTO integration_api_keys (name, key_hash, prefix, created_by)
     VALUES ($1, $2, $3, $4) RETURNING ${publicColumns}`,
    [name, hashApiKey(key), key.slice(0, 17), owner],
  );
  return { key, api_key: result.rows[0] };
}

export async function listApiKeys() {
  return (await pool.query(`SELECT ${publicColumns} FROM integration_api_keys ORDER BY created_at DESC LIMIT 200`)).rows;
}

export async function revokeApiKey(id: string) {
  return (await pool.query(
    `UPDATE integration_api_keys SET revoked_at = COALESCE(revoked_at, now())
     WHERE id = $1 RETURNING ${publicColumns}`, [id],
  )).rows[0] ?? null;
}

export async function authenticateApiKey(key: string | undefined): Promise<string | null> {
  if (!key || !/^cnh_live_[a-f0-9]{64}$/.test(key)) return null;
  const result = await pool.query(
    `UPDATE integration_api_keys SET last_used_at = now()
     WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id`, [hashApiKey(key)],
  );
  return result.rows[0]?.id ?? null;
}
