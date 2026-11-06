import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { applyAdminPasswordReset } from "./admin-password-reset";

test("recuperação administrativa: produção apenas, senha válida, PIN preservado e solicitação aplicada uma única vez", async () => {
  const client = await pool.connect();
  const store = { connect: async () => ({ query: client.query.bind(client), release() {} }) } as any;
  const env = {
    NODE_ENV: "production",
    ADMIN_PASSWORD_RESET_ID: randomUUID(),
    ADMIN_RESET_PASSWORD: "synthetic-reset-password-only",
  };
  try {
    await client.query("CREATE TEMP TABLE admin_users (LIKE public.admin_users INCLUDING ALL)");
    await client.query("CREATE TEMP TABLE security_audit (LIKE public.security_audit INCLUDING ALL)");
    await client.query(
      `INSERT INTO admin_users (username,password_hash,has_pin,pin_hash)
       VALUES ('admin',crypt($1,gen_salt('bf')),true,crypt('123456',gen_salt('bf'))),
              ('other-admin',crypt($1,gen_salt('bf')),false,null)`,
      ["synthetic-old-password"],
    );
    const before = (await client.query("SELECT username,password_hash,pin_hash FROM admin_users ORDER BY username")).rows;
    assert.equal(await applyAdminPasswordReset(store, { ...env, NODE_ENV: "development" }), "disabled");
    assert.equal(await applyAdminPasswordReset(store, { NODE_ENV: "production" }), "disabled");
    await assert.rejects(applyAdminPasswordReset(store, { ...env, ADMIN_PASSWORD_RESET_ID: "invalid" }));
    await assert.rejects(applyAdminPasswordReset(store, { ...env, ADMIN_RESET_PASSWORD: "short" }));
    assert.equal((await client.query("SELECT password_reset_request_id FROM admin_users WHERE username='admin'")).rows[0].password_reset_request_id, null);

    assert.equal(await applyAdminPasswordReset(store, env), "applied");
    const after = (await client.query(
      "SELECT username,password_hash,pin_hash,has_pin,password_reset_request_id FROM admin_users ORDER BY username",
    )).rows;
    assert.notEqual(after[0].password_hash, before[0].password_hash);
    assert.equal(after[0].pin_hash, before[0].pin_hash);
    assert.equal(after[0].has_pin, true);
    assert.equal(after[1].password_hash, before[1].password_hash);
    const matches = await client.query(
      "SELECT password_hash=crypt($1,password_hash) AS matches FROM admin_users WHERE username='admin'",
      [env.ADMIN_RESET_PASSWORD],
    );
    assert.equal(matches.rows[0].matches, true);
    assert.equal((await client.query("SELECT count(*)::int AS n FROM security_audit")).rows[0].n, 1);

    // A normal later password change must survive restarts, including after removing the recovery secret.
    await client.query("UPDATE admin_users SET password_hash=crypt($1,gen_salt('bf')) WHERE username='admin'", ["synthetic-later-password"]);
    assert.equal(await applyAdminPasswordReset(store, { ...env, ADMIN_RESET_PASSWORD: undefined }), "already_applied");
    assert.equal((await client.query("SELECT password_hash=crypt($1,password_hash) AS matches FROM admin_users WHERE username='admin'", ["synthetic-later-password"])).rows[0].matches, true);

    // A failed audit write must roll back both the new hash and the persistent receipt.
    await client.query("ALTER TABLE security_audit ADD CONSTRAINT reject_reset CHECK ((metadata->>'action') <> 'admin_password_reset') NOT VALID");
    await assert.rejects(applyAdminPasswordReset(store, { ...env, ADMIN_PASSWORD_RESET_ID: randomUUID() }));
    assert.equal((await client.query("SELECT password_reset_request_id FROM admin_users WHERE username='admin'")).rows[0].password_reset_request_id, env.ADMIN_PASSWORD_RESET_ID);
    assert.equal((await client.query("SELECT password_hash=crypt($1,password_hash) AS matches FROM admin_users WHERE username='admin'", ["synthetic-later-password"])).rows[0].matches, true);
  } finally {
    client.release(true);
    await pool.end();
  }
});
