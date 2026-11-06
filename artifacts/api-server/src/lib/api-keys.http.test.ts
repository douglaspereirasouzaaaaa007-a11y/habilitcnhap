import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { pool } from "@workspace/db";
import router from "../routes/fn";
import { issueAdminSession } from "./security";
import { hashApiKey } from "./api-keys";

test("owner generates, lists and revokes API keys; legacy token and unauthorized actions fail", async () => {
  const client = await pool.connect();
  const original = pool.query;
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    for (const table of ["integration_api_keys", "admin_users", "cnh_users", "security_rate_limits"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    await client.query("INSERT INTO pg_temp.admin_users (username,password_hash) VALUES ('test-key-owner','synthetic-hash')");
    pool.query = client.query.bind(client) as typeof pool.query;
    const session = await issueAdminSession("test-key-owner");
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.log = { info() {}, error() {}, warn() {} } as unknown as typeof req.log;
      next();
    });
    app.use(router);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const post = async (endpoint: string, body: object, headers: Record<string, string> = {}) => {
      const res = await fetch(`http://127.0.0.1:${port}/fn/${endpoint}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() as any, cache: res.headers.get("cache-control") };
    };
    const admin = (body: object) => post("admin-api", body, { "x-admin-token": session });
    for (const action of ["create_api_key", "list_api_keys", "revoke_api_key"]) {
      assert.equal((await post("admin-api", { action, name: "No access" })).status, 401);
    }
    assert.equal((await admin({ action: "create_api_key", name: " " })).status, 400);
    assert.equal((await admin({ action: "create_api_key", name: "x".repeat(81) })).status, 400);
    const first = await admin({ action: "create_api_key", name: "First integration" });
    const second = await admin({ action: "create_api_key", name: "Second integration" });
    assert.equal(first.status, 201);
    assert.equal(first.cache, "no-store");
    assert.match(first.body.key, /^cnh_live_[a-f0-9]{64}$/);
    assert.notEqual(first.body.key, second.body.key);
    assert.equal(first.body.api_key.key_hash, undefined);
    const stored = (await client.query("SELECT key_hash FROM pg_temp.integration_api_keys WHERE id=$1", [first.body.api_key.id])).rows[0];
    assert.equal(stored.key_hash, hashApiKey(first.body.key));
    const listed = await admin({ action: "list_api_keys" });
    assert.equal(listed.body.api_keys.length, 2);
    assert.equal(JSON.stringify(listed.body).includes(first.body.key), false);
    assert.equal(JSON.stringify(listed.body).includes(stored.key_hash), false);
    const request = { action: "status", cpf: "00000000101" };
    assert.equal((await post("auto-process-cnh", request)).status, 401);
    assert.equal((await post("auto-process-cnh", request, { "x-api-token": first.body.key })).status, 401);
    assert.equal((await post("auto-process-cnh", request, { "x-api-key": "invalid" })).status, 401);
    // A missing CPF record is reached only after successful authentication.
    assert.equal((await post("auto-process-cnh", request, { "x-api-key": first.body.key })).status, 404);
    const used = await admin({ action: "list_api_keys" });
    assert.ok(used.body.api_keys.find((key: any) => key.id === first.body.api_key.id).last_used_at);
    assert.equal((await admin({ action: "revoke_api_key", key_id: "invalid" })).status, 400);
    assert.equal((await admin({ action: "revoke_api_key", key_id: first.body.api_key.id })).body.success, true);
    assert.equal((await post("auto-process-cnh", request, { "x-api-key": first.body.key })).status, 401);
    assert.equal((await post("auto-process-cnh", request, { "x-api-key": second.body.key })).status, 404);
    assert.equal((await post("admin-api", { action: "list_api_keys" }, { "x-admin-token": second.body.key })).status, 401);
  } finally {
    pool.query = original;
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    client.release(true);
    await pool.end();
  }
});
