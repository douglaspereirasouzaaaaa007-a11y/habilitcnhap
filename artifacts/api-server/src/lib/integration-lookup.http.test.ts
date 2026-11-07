import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { pool } from "@workspace/db";
import router from "../routes/fn";
import { createApiKey } from "./api-keys";
import { integrationPhoto } from "./integration-cnh";

test("CPF lookup returns credentials only with active API key, without hashes or mutations", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    for (const table of ["cnh_users", "integration_api_keys", "security_rate_limits"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII=";
    await client.query(`INSERT INTO cnh_users(username,cpf,nome,categoria,foto_condutor,created_at,expires_at,
      password_hash,plain_password,pdf_base64,image_front)
      VALUES ('legacy-active','00000000101','TESTE PERFIL','AB',$1,'2026-01-01T15:30:00Z','2030-01-01T15:30:00Z',
        'hash-secret','plain-secret','pdf-secret','crop-secret')`, [png]);
    await client.query(`INSERT INTO cnh_users(username,cpf,nome,is_active,status,password_hash,created_at)
      VALUES ('000.000.001-01','000.000.001-01','TESTE DUPLICATA',false,'deactivated','hash-secret',now())`);
    // Login exists even if a legacy row has no CPF field or no expiry.
    await client.query(`INSERT INTO cnh_users(username,cpf,nome,password_hash,categoria)
      VALUES ('000.000.001-02',null,'TESTE SEM VENCIMENTO','hash-secret',null)`);
    pool.query = client.query.bind(client) as typeof pool.query;
    const { key } = await createApiKey("lookup synthetic integration", "test");
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.log = { info() {}, error() {}, warn() {} } as any; next(); });
    app.use(router);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const post = async (cpf: unknown, token: string | null = key) => {
      const response = await fetch(`http://127.0.0.1:${port}/fn/auto-process-cnh`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(token ? { "x-api-key": token } : {}) },
        body: JSON.stringify({ action: "consultar_cpf", cpf }),
      });
      return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() as any };
    };
    for (const token of [null, "bad-key"]) {
      const denied = await post("00000000101", token);
      assert.equal(denied.status, 401);
      assert.equal(Object.hasOwn(denied.body, "password"), false);
      assert.equal(JSON.stringify(denied.body).includes("plain-secret"), false);
    }
    for (const invalid of [undefined, null, 101, {}, [], "123", ""]) assert.equal((await post(invalid)).status, 400);
    const snapshot = async () => (await client.query("SELECT row_to_json(u) AS value FROM cnh_users u ORDER BY id")).rows;
    const before = await snapshot();
    const first = await post("00000000101");
    assert.equal(first.status, 200);
    assert.equal(first.cache, "no-store");
    assert.deepEqual(first.body, { success: true, exists: true, cpf: "000.000.001-01",
      user_id: before.find((r) => r.value.username === "legacy-active")!.value.id,
      login: "legacy-active", nome: "TESTE PERFIL", categoria: "AB",
      password: "plain-secret", password_available: true,
      foto_condutor: `data:image/png;base64,${png}`,
      created_at: "2026-01-01T15:30:00.000Z", expires_at: "2030-01-01T15:30:00.000Z",
      is_active: true, status: "active", login_disponivel: true, dias_restantes: first.body.dias_restantes });
    assert.ok(first.body.dias_restantes > 0);
    assert.deepEqual((await post("000.000.001-01")).body, first.body);
    for (const secret of ["password_hash", "plain_password", "pdf_base64", "image_front", "hash-secret", "pdf-secret", "crop-secret"]) {
      assert.equal(JSON.stringify(first.body).includes(secret), false);
    }
    const noExpiry = (await post("00000000102")).body;
    assert.equal(noExpiry.exists, true); assert.equal(noExpiry.login_disponivel, true);
    assert.equal(noExpiry.foto_condutor, null); assert.equal(noExpiry.categoria, null);
    assert.equal(noExpiry.expires_at, null); assert.equal(noExpiry.dias_restantes, null);
    assert.equal(noExpiry.password, null); assert.equal(noExpiry.password_available, false);
    const absent = await post("00000000103");
    assert.equal(absent.status, 200);
    assert.deepEqual(absent.body, { success: true, exists: false, cpf: "000.000.001-03", login_disponivel: false });
    assert.deepEqual(await snapshot(), before); // Lookup never creates or updates accounts.
    await client.query("UPDATE cnh_users SET expires_at=now()-interval '1 second' WHERE username='legacy-active'");
    const expired = (await post("00000000101")).body;
    assert.equal(expired.exists, true); assert.equal(expired.status, "expired");
    assert.equal(expired.login_disponivel, false); assert.equal(expired.dias_restantes, 0);
    await client.query("UPDATE cnh_users SET is_active=false,status='deactivated' WHERE username='legacy-active'");
    const inactive = (await post("00000000101")).body;
    assert.equal(inactive.exists, true); assert.equal(inactive.status, "deactivated");
    assert.equal(inactive.login_disponivel, false);
    assert.equal(integrationPhoto("/api/storage/example.jpg", "https://example.test"), "https://example.test/api/storage/example.jpg");
    assert.equal(integrationPhoto("https://example.test/photo.jpg", "https://other.test"), "https://example.test/photo.jpg");
    for (const bad of ["javascript:alert(1)", "not-an-image", "data:text/html;base64,PHNjcmlwdD4=", ""]) {
      assert.equal(integrationPhoto(bad, "https://example.test"), null);
    }
    await client.query("UPDATE integration_api_keys SET revoked_at=now()");
    assert.equal((await post("00000000101")).status, 401);
  } finally {
    pool.query = originalQuery;
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    client.release(true);
    await pool.end();
  }
});
