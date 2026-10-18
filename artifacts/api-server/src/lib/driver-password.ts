import type { PoolClient } from "@workspace/db";

export interface PasswordChange {
  user_id: string;
  current_password: string;
  new_password: string;
}

/** Atomically verify the current credential and update only that user's password. */
export async function changeDriverPassword(store: Pick<PoolClient, "query">, input: PasswordChange): Promise<boolean> {
  const result = await store.query<{ id: string }>(
    `UPDATE cnh_users
        SET password_hash = crypt($3, gen_salt('bf')), plain_password = $3, updated_at = now()
      WHERE id = $1 AND plain_password = $2
        AND is_active IS DISTINCT FROM false
        AND status IS DISTINCT FROM 'deactivated'
        AND (expires_at IS NULL OR expires_at > now())
      RETURNING id`,
    [input.user_id, input.current_password, input.new_password],
  );
  return result.rows.length === 1;
}
