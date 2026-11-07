import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { pool } from "@workspace/db";
import router from "../routes/fn";
import { createApiKey } from "./api-keys";
import { upsertIntegrationCnh } from "./integration-cnh";

function pdf(label: string) {
  const text = `BT /F1 18 Tf 30 100 Td (${label}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let content = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const position = Buffer.byteLength(content);
    content += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return position;
  });
  const start = Buffer.byteLength(content);
  content += `xref\n0 6\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(content).toString("base64");
}

test("API substitutes CPF automatically, normalizes legacy accounts, preserves history and serializes concurrent replacements", async () => {
  const connect = pool.connect, query = pool.query;
  const acquire = connect.bind(pool) as unknown as () => Promise<{
    query: typeof pool.query; release(destroy?: boolean): void;
  }>;
  const schema = `test_cnh_replace_${randomUUID().replaceAll("-", "")}`;
  const setup = await acquire();
  let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
  try {
    await setup.query(`CREATE SCHEMA "${schema}"`);
    await setup.query(`SET search_path TO "${schema}",public`);
    for (const table of ["cnh_users", "cnh_crop_template", "integration_api_keys", "admin_users", "security_rate_limits"]) {
      await setup.query(`CREATE TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    await setup.query("CREATE TRIGGER require_pdf_for_new_cnh BEFORE INSERT ON cnh_users FOR EACH ROW EXECUTE FUNCTION public.enforce_new_cnh_pdf()");
    setup.release();
    // Shared isolated schema permits real overlapping transactions, unlike one
    // mocked client or per-connection TEMP tables. Never change public records.
    pool.connect = (async () => {
      const client = await acquire();
      await client.query(`SET search_path TO "${schema}",public`);
      return client;
    }) as any;
    pool.query = (async (sql: string, values?: any[]) => {
      const client = await pool.connect();
      try { return await client.query(sql, values); } finally { client.release(); }
    }) as any;
    const { key } = await createApiKey("synthetic replacement test", "test");
    const app = express();
    app.use(express.json({ limit: "5mb" }));
    app.use((req, _res, next) => { req.log = { info() {}, error() {}, warn() {} } as any; next(); });
    app.use(router);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const post = async (body: object, endpoint = "auto-process-cnh", auth = true) => {
      const response = await fetch(`http://127.0.0.1:${port}/fn/${endpoint}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { "x-api-key": key } : {}) },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() as any };
    };
    const firstPdf = pdf("TESTE SEM VALOR");
    const input = { cpf: "00000000101", nome: "TESTE API", password: "synthetic-first", pdf_base64: firstPdf,
      cursos_especializados: [{ codigo: "CETE" }], veiculos: [{ id: "synthetic-vehicle" }] };
    assert.equal((await post(input, undefined, false)).status, 401);
    const first = await post(input);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.success, true);
    assert.equal(first.body.replaced, false);
    const id = first.body.user_id;
    const secondPdf = pdf("TESTE SUBSTITUIDO SEM VALOR");
    const update = { cpf: "000.000.001-01", nome: "TESTE NOVO", senha: "synthetic-second", pdf_base64: secondPdf };
    const second = await post({ ...update, action: "create" });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.replaced, true);
    assert.equal(second.body.user_id, id);
    assert.equal(second.body.login, "000.000.001-01");
    assert.equal(second.body.password, update.senha);
    const read = async () => (await pool.query("SELECT * FROM cnh_users WHERE id=$1", [id])).rows[0];
    let row = await read();
    assert.equal(row.pdf_base64, secondPdf);
    assert.equal(row.nome, update.nome);
    assert.equal(row.veiculos[0].id, "synthetic-vehicle");
    assert.equal(row.cursos_especializados[0].codigo, "CETE");
    assert.ok(row.image_front && row.image_back && row.image_detail && row.image_qrcode);
    assert.equal((await post({ cpf: input.cpf, password: update.senha }, "user-login")).body.success, true);
    assert.equal((await post({ cpf: input.cpf, password: input.password }, "user-login")).body.success, false);
    // Legacy numeric username/CPF, missing image, expired and deactivated.
    await pool.query(`UPDATE cnh_users SET username=$2,cpf=$2,is_active=false,status='expired',
      expires_at=now()-interval '1 day', image_front=null WHERE id=$1`, [id, input.cpf]);
    await assert.rejects(upsertIntegrationCnh("SELECT missing_column FROM cnh_users", [], input.cpf));
    assert.equal((await read()).username, input.cpf); // Rename was rolled back.
    const renewed = await post({ ...update, cpf: input.cpf });
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.equal(renewed.body.user_id, id);
    row = await read();
    assert.equal(row.status, "active");
    assert.equal(row.is_active, true);
    assert.ok(new Date(row.expires_at).getTime() > Date.now());
    // A legacy login can reserve this CPF as username while its CPF field is
    // empty, explaining why searching only the CPF column did not find it.
    await pool.query("UPDATE cnh_users SET cpf=null WHERE id=$1", [id]);
    const hidden = await post(update);
    assert.equal(hidden.status, 200, JSON.stringify(hidden.body));
    assert.equal(hidden.body.user_id, id);
    row = await read();
    assert.equal(row.cpf, "000.000.001-01");
    // A newer duplicate with the SAME password must not shadow the canonical login.
    await pool.query(`INSERT INTO cnh_users(username,cpf,nome,password_hash,plain_password,pdf_base64,
      image_front,image_back,image_detail,image_qrcode,created_at)
      VALUES ('synthetic-old-duplicate',$1,'TESTE DUPLICADO',$2,$3,$4,$5,$6,$7,$8,now()+interval '1 minute')`,
    [input.cpf, row.password_hash, update.senha, row.pdf_base64, row.image_front, row.image_back, row.image_detail, row.image_qrcode]);
    const results = await Promise.all([post(update), post({ ...update, nome: "TESTE CONCORRENTE" })]);
    for (const result of results) {
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.success, true); assert.equal(result.body.user_id, id);
    }
    assert.equal((await pool.query("SELECT id FROM cnh_users WHERE is_active=true AND status='active'")).rowCount, 1);
    assert.equal((await pool.query("SELECT id FROM cnh_users")).rowCount, 2); // History retained.
    assert.equal((await post({ cpf: input.cpf, password: update.senha }, "user-login")).body.user.id, id);
    const before = JSON.stringify(await read());
    for (const badPdf of ["invalid", Buffer.from("%PDF-1.4\n" + "bad-pdf ".repeat(30) + "\n%%EOF").toString("base64")]) {
      assert.equal((await post({ ...update, pdf_base64: badPdf })).status, 422);
      assert.equal(JSON.stringify(await read()), before);
    }
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    pool.connect = connect; pool.query = query;
    const cleanup = await acquire();
    try {
      await cleanup.query("SET search_path TO public");
      await cleanup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally { cleanup.release(true); }
    await pool.end();
  }
});
