import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { exportBackup, importBackup, validateBackup } from "./backups";

// Minimal, real PDF containing only "TESTE SEM VALOR", never a licence.
function testPdf(): string {
  const stream = "BT /F1 24 Tf 40 200 Td (TESTE SEM VALOR) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf).toString("base64");
}

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII=";
const template = Object.fromEntries(
  ["front", "back", "detail", "qr"].flatMap((part) => ["x", "y", "w", "h"].map((axis) => [`${part}_${axis}`, axis === "w" || axis === "h" ? 50 : 0])),
);
const fixture = () => ({
  id: randomUUID(), cpf: "000.000.001-01", username: "teste-sintetico-backup",
  nome: "TESTE SINTÉTICO", plain_password: "synthetic-backup-only-password",
  pdf_base64: testPdf(), image_front: png, image_back: png, image_detail: png, image_qrcode: png,
  historico_emissoes: [{ teste: true }], bloqueios_ativos: [], pid: [],
  habilitacao_estrangeira: [], veiculos: [{ id: "fixture", placa: "TESTE" }],
  cursos_especializados: [], uf_dominio: "SP", uf_habilitacao_atual: "SP",
  created_at: "2026-01-01T00:00:00.000Z", expires_at: null, status: "active", is_active: true,
});

test("backup: validação, snapshot completo, restauração transacional, duplicados e rollback em banco isolado", async () => {
  const client = await pool.connect();
  const connect = pool.connect;
  try {
    // Temporary tables shadow real tables; no user records are changed.
    await client.query("CREATE TEMP TABLE cnh_users (LIKE public.cnh_users INCLUDING ALL)");
    await client.query("CREATE TEMP TABLE cnh_crop_template (LIKE public.cnh_crop_template INCLUDING ALL)");
    pool.connect = (async () => ({ query: client.query.bind(client), release() {} })) as any;

    assert.throws(() => validateBackup({ users: "not-an-array" }));
    assert.throws(() => validateBackup({ users: [fixture(), { cpf: "invalido" }] }));
    assert.throws(() => validateBackup({ users: [], version: 100 }));
    assert.throws(() => validateBackup({ crop_template: { ...template, front_w: -1 } }));
    const first = fixture();
    assert.deepEqual(await importBackup({ version: 3, users: [first], crop_template: template }),
      { imported: 1, skipped: 0, template_restored: true });
    let backup = JSON.parse(JSON.stringify(await exportBackup()));
    assert.equal(backup.total_users, 1);
    assert.equal(backup.users[0].id, first.id);
    assert.equal(backup.users[0].pdf_base64, first.pdf_base64);
    assert.deepEqual(backup.users[0].veiculos, first.veiculos);
    assert.deepEqual(backup.users[0].cursos_especializados, []);
    assert.equal(backup.users[0].uf_dominio, "SP");
    assert.match(backup.users[0].password_hash, /^\$2/);
    assert.deepEqual(await importBackup(backup), { imported: 0, skipped: 1, template_restored: true });
    await client.query("DELETE FROM cnh_users");
    await importBackup(backup);
    assert.equal((await exportBackup()).users[0].password_hash, backup.users[0].password_hash);
    const auth = await client.query("SELECT id FROM cnh_users WHERE password_hash=crypt($1,password_hash)", [first.plain_password]);
    assert.equal(auth.rowCount, 1);

    // A later conflicting ID must roll back earlier inserted rows and template changes.
    const second = { ...fixture(), id: randomUUID(), cpf: "000.000.001-02", username: "teste-segundo" };
    const conflicting = { ...fixture(), id: first.id, cpf: "000.000.001-03", username: "teste-conflito" };
    await assert.rejects(importBackup({ users: [second, conflicting], crop_template: template }));
    assert.equal((await exportBackup()).total_users, 1);
    await assert.rejects(importBackup({ users: [second, { ...conflicting, pdf_base64: "invalido" }] }));
    assert.equal((await exportBackup()).total_users, 1);

    // Recover legacy images from a real, synthetic PDF.
    const legacy: Record<string, any> = { ...second };
    for (const key of ["image_front", "image_back", "image_detail", "image_qrcode"]) delete legacy[key];
    await importBackup({ version: 3, users: [legacy] });
    backup = JSON.parse(JSON.stringify(await exportBackup()));
    assert.equal(backup.total_users, 2);
    assert.match(backup.users.find((u: any) => u.id === second.id).image_front, /^data:image\//);
    await client.query("DELETE FROM cnh_users");
    await client.query("DELETE FROM cnh_crop_template");
    assert.deepEqual(await importBackup(await exportBackup()), { imported: 0, skipped: 0, template_restored: false });
  } finally {
    pool.connect = connect;
    client.release(true);
    await pool.end();
  }
});
