import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { pool } from "@workspace/db";
import passwordRouter from "../routes/driver-password";
import fnRouter from "../routes/fn";
import { auditRequests } from "./security";

test("real SQL password change is isolated, atomic, audited and compatible with legacy login", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const events: unknown[] = [];
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    // All account, audit and rate-limit writes in this test are connection-local.
    await client.query("CREATE TEMP TABLE cnh_users (LIKE public.cnh_users INCLUDING DEFAULTS)");
    await client.query("CREATE TEMP TABLE security_rate_limits (key text, window_start timestamptz, count integer, PRIMARY KEY(key, window_start))");
    await client.query("CREATE TEMP TABLE security_audit (request_id uuid, metadata jsonb)");
    const first = randomUUID(), other = randomUUID(), expired = randomUUID();
    for (const [id, cpf, password, expiry] of [
      [first, "00000000001", "Original-test-7788", "2099-01-01"],
      [other, "00000000002", "Other-test-8899", "2099-01-01"],
      [expired, "00000000003", "Expired-test-9900", "2020-01-01"],
    ]) {
      await client.query(`INSERT INTO pg_temp.cnh_users
        (id,username,cpf,nome,sexo,password_hash,plain_password,is_active,status,expires_at,
          pdf_base64,image_front,image_back,image_detail,image_qrcode,quadro_observacoes_cnh,permissionario)
        VALUES ($1,$2,$2,'Synthetic driver','Masculino',crypt($3,gen_salt('bf')),$3,true,'active',$4,
          'synthetic-pdf-unchanged','front-unchanged','back-unchanged','detail-unchanged','qr-unchanged','EAR; MOPP','false')`,
      [id, cpf, password, expiry]);
    }
    const snapshot = (await client.query("SELECT * FROM pg_temp.cnh_users ORDER BY id")).rows;
    pool.query = client.query.bind(client) as typeof pool.query;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.log = { info: (...args: unknown[]) => events.push(args), error: (...args: unknown[]) => events.push(args) } as unknown as typeof req.log;
      next();
    });
    app.use(auditRequests);
    app.use("/api", passwordRouter);
    app.use("/api", fnRouter);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api`;
    const post = async (route: string, body: unknown) => {
      const response = await fetch(`${base}/fn/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() as { success?: boolean; user?: Record<string, unknown> } };
    };
    const change = (id: string, current: string, next: string) =>
      post("user-change-password", { user_id: id, current_password: current, new_password: next });
    const resetLimits = () => client.query("TRUNCATE pg_temp.security_rate_limits");

    assert.equal((await post("user-change-password", {})).status, 400);
    assert.equal((await change(first, "wrong-password", "New-test-1122")).status, 401);
    assert.equal((await change(other, "Original-test-7788", "New-test-1122")).status, 401);
    assert.equal((await change(first, "Original-test-7788", "short")).status, 400);
    assert.equal((await change(first, "Original-test-7788", "Original-test-7788")).status, 400);
    assert.equal((await change(first, "Original-test-7788", "é".repeat(40))).status, 400);
    assert.equal((await change(expired, "Expired-test-9900", "New-test-1122")).status, 401);
    await resetLimits();
    const changed = await change(first, "Original-test-7788", "New-test-1122");
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.data, { success: true });
    assert.equal((await post("user-login", { user_id: first, password: "Original-test-7788" })).data.success, false);
    const login = await post("user-login", { user_id: first, password: "New-test-1122" });
    assert.equal(login.data.success, true);
    assert.ok(login.data.user);
    assert.equal(login.data.user.id, first);
    assert.ok(login.data.user.image_front);
    assert.equal(login.data.user.plain_password, undefined);
    assert.equal((await post("user-login", { user_id: other, password: "Other-test-8899" })).data.success, true);
    const hash = await client.query("SELECT password_hash=crypt(plain_password,password_hash) AS valid FROM pg_temp.cnh_users WHERE id=$1", [first]);
    assert.equal(hash.rows[0].valid, true);

    await resetLimits();
    const simultaneous = await Promise.all([
      change(first, "New-test-1122", "Concurrent-A-3344"),
      change(first, "New-test-1122", "Concurrent-B-5566"),
    ]);
    assert.deepEqual(simultaneous.map(r => r.status).sort(), [200, 401]);
    const after = (await client.query("SELECT * FROM pg_temp.cnh_users ORDER BY id")).rows;
    for (let i = 0; i < after.length; i++) {
      if (after[i].id !== first) { assert.deepEqual(after[i], snapshot[i]); continue; }
      const stripCredentials = (row: Record<string, unknown>) => Object.fromEntries(
        Object.entries(row).filter(([key]) => !["plain_password", "password_hash", "updated_at"].includes(key)));
      assert.deepEqual(stripCredentials(after[i]), stripCredentials(snapshot[i]), "only credentials may change");
    }
    await resetLimits();
    for (let i = 0; i < 5; i++) assert.equal((await change(other, "wrong", "Never-saved-7788")).status, 401);
    assert.equal((await change(other, "wrong", "Never-saved-7788")).status, 429);
    const logs = JSON.stringify(events);
    for (const secret of ["Original-test-7788", "New-test-1122", "Concurrent-A-3344", "Concurrent-B-5566", "Other-test-8899"]) {
      assert.equal(logs.includes(secret), false, "logs must not contain passwords");
    }
    const audit = await client.query("SELECT count(*) FROM pg_temp.security_audit WHERE metadata->>'actor'=$1", [`driver:${first}`]);
    assert.ok(Number(audit.rows[0].count) >= 2);
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    pool.query = originalQuery;
    await client.query("DROP TABLE IF EXISTS pg_temp.cnh_users, pg_temp.security_rate_limits, pg_temp.security_audit");
    client.release();
    await pool.end();
  }
});
