import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { pool } from "@workspace/db";
import fnRouter from "../routes/fn";
import backupsRouter from "../routes/backups";
import { gunzipSync } from "node:zlib";

test("backup HTTP: login, PIN, autorização, download e importação com o contrato real", async () => {
  const client = await pool.connect();
  const query = pool.query, connect = pool.connect;
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    for (const table of ["cnh_users", "cnh_crop_template", "admin_users", "security_rate_limits"]) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    await client.query(
      "INSERT INTO admin_users (username,password_hash) VALUES ('teste-http',crypt($1,gen_salt('bf')))",
      ["synthetic-password-for-tests"],
    );
    pool.query = client.query.bind(client) as any;
    pool.connect = (async () => ({ query: client.query.bind(client), release() {} })) as any;
    const app = express();
    app.use((req, _res, next) => { (req as any).log = { error() {}, warn() {}, info() {} }; next(); });
    app.use("/api", backupsRouter);
    app.use(express.json());
    app.use("/api", fnRouter);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const post = async (route: string, body: unknown, token?: string) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/fn/${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { "x-admin-token": token } : {}) },
        body: JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() as any };
    };
    assert.equal((await post("admin-api", { action: "export_backup" })).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/backups/export`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/backups/catalog`)).status, 401);
    assert.equal((await post("admin-api", { action: "import_backup", backup: { users: [] } })).status, 401);
    const login = await post("admin-login", { username: "teste-http", password: "synthetic-password-for-tests" });
    assert.equal(login.data.success, true);
    assert.equal(login.data.has_pin, false);
    // Password-only challenge must never access the backup.
    assert.equal((await post("admin-api", { action: "export_backup" }, login.data.token)).status, 401);
    const setup = await post("admin-login", {
      username: "teste-http", password: "synthetic-password-for-tests", set_pin: true, new_pin: "987654",
    });
    assert.equal(setup.data.success, true);
    const token = setup.data.token;
    const catalog = await fetch(`http://127.0.0.1:${port}/api/backups/catalog`, { headers: { "x-admin-token": token } });
    assert.deepEqual((await catalog.json() as any).entries, []);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/backups/catalog?after=invalid`, { headers: { "x-admin-token": token } })).status, 400);
    const downloaded = await fetch(`http://127.0.0.1:${port}/api/backups/export`, { headers: { "x-admin-token": token } });
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.headers.get("cache-control"), "no-store");
    assert.match(downloaded.headers.get("content-type")!, /application\/gzip/);
    const archive = Buffer.from(await downloaded.arrayBuffer());
    assert.match(gunzipSync(archive).toString(), /"total_users":0/);
    const restoredArchive = await fetch(`http://127.0.0.1:${port}/api/backups/import`, {
      method: "POST", headers: { "x-admin-token": token, "Content-Type": "application/octet-stream" }, body: archive,
    });
    assert.equal((await restoredArchive.json() as any).success, true);
    const corruptArchive = await fetch(`http://127.0.0.1:${port}/api/backups/import`, {
      method: "POST", headers: { "x-admin-token": token, "Content-Type": "application/octet-stream" }, body: archive.subarray(0, 12),
    });
    assert.equal((await corruptArchive.json() as any).success, false);
    const empty = await post("admin-api", { action: "export_backup" }, token);
    assert.equal(empty.status, 200);
    assert.equal(empty.data.backup.version, 4);
    assert.deepEqual(empty.data.backup.users, []);
    const restore = await post("admin-api", { action: "import_backup", backup: empty.data.backup }, token);
    assert.equal(restore.data.success, true);
    assert.equal(restore.data.imported, 0);
    const invalid = await post("admin-api", { action: "import_backup", backup: { users: [{ cpf: "invalido" }] } }, token);
    assert.equal(invalid.status, 422);
    assert.equal(invalid.data.success, false);
    const loginWithPin = await post("admin-login", { username: "teste-http", password: "synthetic-password-for-tests" });
    assert.equal(loginWithPin.data.has_pin, true);
    const verified = await post("admin-login", { username: "teste-http", verify_pin: true, pin: "987654" }, loginWithPin.data.token);
    assert.equal(verified.data.success, true);
    assert.equal((await post("admin-api", { action: "export_backup" }, verified.data.token)).status, 200);
    assert.equal((await client.query("SELECT count(*)::int AS n FROM cnh_users")).rows[0].n, 0);
  } finally {
    pool.query = query;
    pool.connect = connect;
    if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    client.release(true);
    await pool.end();
  }
});
