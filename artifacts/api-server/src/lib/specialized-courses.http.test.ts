import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { pool } from "@workspace/db";
import fnRouter from "../routes/fn";

test("cursos: HTTP e SQL reais preservam documentos e credenciais, validam listas e atualizam a sessão", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const oldToken = process.env.CNH_API_TOKEN;
  const token = "synthetic-api-course-test-only";
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    await client.query("CREATE TEMP TABLE cnh_users (LIKE public.cnh_users INCLUDING DEFAULTS)");
    await client.query("CREATE TEMP TABLE security_rate_limits (key text, window_start timestamptz, count integer, PRIMARY KEY(key, window_start))");
    const id = randomUUID(), other = randomUUID();
    for (const [uid, cpf] of [[id, "000.000.001-01"], [other, "000.000.001-02"]]) {
      await client.query(`INSERT INTO pg_temp.cnh_users
        (id,username,cpf,nome,sexo,password_hash,plain_password,is_active,status,expires_at,
          pdf_base64,image_front,image_back,image_detail,image_qrcode,quadro_observacoes_cnh,veiculos)
        VALUES ($1,$2,$2,'Synthetic courses','MASCULINO',crypt('Synthetic-pass-345',gen_salt('bf')),
          'Synthetic-pass-345',true,'active','2099-01-01','pdf-original','front','back','detail','qr','EAR; MOPP','[]')`, [uid, cpf]);
    }
    const before = (await client.query("SELECT * FROM pg_temp.cnh_users ORDER BY id")).rows;
    pool.query = client.query.bind(client) as typeof pool.query;
    process.env.CNH_API_TOKEN = token;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.log = { info() {}, error() {}, warn() {} } as unknown as typeof req.log;
      next();
    });
    app.use(fnRouter);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server!.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const post = async (name: string, body: unknown, auth = true) => {
      const response = await fetch(`http://127.0.0.1:${port}/fn/${name}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { "x-api-token": token } : {}) }, body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() as Record<string, any> };
    };
    const edit = (courses: unknown) => post("auto-process-cnh", { action: "update_courses", cpf: "00000000101", cursos_especializados: courses });
    assert.equal((await post("auto-process-cnh", { action: "get_courses", cpf: "00000000101" }, false)).status, 401);
    const update = await edit([{ codigo: "MOPP", validade: "29/07/2029" }, { codigo: "CETE", validade: null }]);
    assert.equal(update.body.success, true);
    assert.deepEqual(update.body.cursos_especializados, [{ codigo: "CETPP", validade: "2029-07-29" }, { codigo: "CETE", validade: null }]);
    const login = await post("user-login", { cpf: "00000000101", password: "Synthetic-pass-345" }, false);
    assert.equal(login.body.success, true);
    assert.equal(login.body.user.sexo, "Masculino");
    const courseToken = login.body.user.courses_token;
    assert.equal(typeof courseToken, "string");
    assert.equal((await post("user-courses", { token: courseToken }, false)).body.cursos_especializados.length, 2);
    for (const invalid of [[{ codigo: "EAR" }], [{ codigo: "CETE", validade: "2029-02-29" }], [{ codigo: "MOPP" }, { codigo: "CETPP" }], null]) {
      assert.equal((await edit(invalid)).status, 400);
    }
    assert.equal((await post("auto-process-cnh", { action: "get_courses", cpf: "00000000101" })).body.cursos_especializados.length, 2);
    assert.equal((await edit([])).body.success, true);
    assert.deepEqual((await post("user-courses", { token: courseToken }, false)).body.cursos_especializados, []);
    assert.equal((await post("user-courses", { token: `${courseToken}x` }, false)).status, 401);
    assert.equal((await post("auto-process-cnh", { action: "update_courses", cpf: "00000000199", cursos_especializados: [] })).status, 404);
    const after = (await client.query("SELECT * FROM pg_temp.cnh_users ORDER BY id")).rows;
    for (let i = 0; i < before.length; i++) {
      for (const key of Object.keys(before[i])) {
        if (!["cursos_especializados", "updated_at"].includes(key)) assert.deepEqual(after[i][key], before[i][key], key);
      }
    }
    await client.query("UPDATE pg_temp.cnh_users SET is_active=false WHERE id=$1", [id]);
    assert.equal((await post("user-courses", { token: courseToken }, false)).status, 403);
  } finally {
    pool.query = originalQuery;
    if (oldToken === undefined) delete process.env.CNH_API_TOKEN;
    else process.env.CNH_API_TOKEN = oldToken;
    if (server) await new Promise<void>((resolve, reject) => server!.close(err => err ? reject(err) : resolve()));
    client.release(true);
    await pool.end();
  }
});
