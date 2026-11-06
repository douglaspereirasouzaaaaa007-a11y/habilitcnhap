import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { exportBackup, importBackup, validateBackup, restoreBackupRows } from "./backups";
import { exportBackupLines, importCompressedBackup } from "./backup-transfer";
import { Readable } from "node:stream";
import { gzipSync, gunzipSync } from "node:zlib";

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
    // LIKE does not clone triggers. Exercise the REAL database insertion rule,
    // otherwise a nullable-document round trip can pass only in the test table.
    await client.query("CREATE TRIGGER require_pdf_for_new_cnh BEFORE INSERT ON cnh_users FOR EACH ROW EXECUTE FUNCTION public.enforce_new_cnh_pdf()");
    pool.connect = (async () => ({ query: client.query.bind(client), release() {} })) as any;

    assert.throws(() => validateBackup({ users: "not-an-array" }));
    assert.throws(() => validateBackup({ users: [fixture(), { cpf: "invalido" }] }));
    assert.throws(() => validateBackup({ users: [], version: 100 }));
    assert.throws(() => validateBackup({ users: [], total_users: 1 }));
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
    assert.equal(backup.users[0].image_front, png);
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

    // New transfer format: larger than the former 35 MB JSON limit, processed
    // record-by-record. Only synthetic data; never touch real user documents.
    const large = fixture();
    large.nome = "TESTE BACKUP GRANDE";
    const photo = "data:image/png;base64," + "A".repeat(36 * 1024 * 1024);
    await importBackup({ users: [{ ...large, foto_condutor: photo }], crop_template: template });
    const lines: string[] = [];
    for await (const line of exportBackupLines()) lines.push(line);
    const archive = gzipSync(lines.join(""));
    const parsed = gunzipSync(archive).toString().trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(parsed[0].version, 5);
    assert.equal(parsed.at(-1).total_users, 1);
    assert.equal(parsed[1].user.image_front, png);
    assert.equal(parsed[1].user.foto_condutor, photo);
    await client.query("DELETE FROM cnh_users");
    assert.deepEqual(await importCompressedBackup(Readable.from([archive])),
      { imported: 1, skipped: 0, template_restored: true });
    assert.equal((await exportBackup()).users[0].foto_condutor, photo);
    assert.equal((await exportBackup()).users[0].password_hash, parsed[1].user.password_hash);
    assert.equal((await importCompressedBackup(Readable.from([archive]))).skipped, 1);
    const incomplete = validateBackup({ users: [{
      ...fixture(), cpf: null, username: "legado-sem-documento", pdf_base64: null,
      image_front: null, image_back: null, image_detail: null, image_qrcode: null,
    }] }, true).users[0];
    assert.equal(incomplete.pdf_base64, null);
    assert.equal(incomplete.cpf, null);
    const triggerMode = async () => (await client.query(
      "SELECT tgenabled FROM pg_trigger WHERE tgrelid='cnh_users'::regclass AND tgname='require_pdf_for_new_cnh'",
    )).rows[0].tgenabled;
    const rejectNormalIncomplete = () => client.query(
      "INSERT INTO cnh_users(username,password_hash) VALUES ('normal-must-reject','not-a-real-password')",
    );
    await assert.rejects(rejectNormalIncomplete(), /Novo cadastro exige PDF/);
    // A failure after pausing the guard must restore both data AND trigger mode.
    await assert.rejects(restoreBackupRows([
      incomplete, { ...incomplete, id: large.id, username: "legacy-id-conflict" },
    ], null));
    assert.equal((await client.query("SELECT id FROM cnh_users WHERE username=$1", [incomplete.username])).rowCount, 0);
    assert.equal(await triggerMode(), "O");
    await assert.rejects(rejectNormalIncomplete(), /Novo cadastro exige PDF/);
    await restoreBackupRows([incomplete], null);
    assert.equal(await triggerMode(), "O");
    await assert.rejects(rejectNormalIncomplete(), /Novo cadastro exige PDF/);
    const incompleteArchive: string[] = [];
    for await (const line of exportBackupLines()) incompleteArchive.push(line);
    await client.query("DELETE FROM cnh_users WHERE username=$1", [incomplete.username]);
    const incompleteResult = await importCompressedBackup(Readable.from([gzipSync(incompleteArchive.join(""))]));
    assert.equal(incompleteResult.imported, 1);
    assert.equal(incompleteResult.skipped, 1);
    const preserved = (await client.query("SELECT cpf,pdf_base64,image_front FROM cnh_users WHERE username=$1", [incomplete.username])).rows[0];
    assert.deepEqual(preserved, { cpf: null, pdf_base64: null, image_front: null });
    await client.query("DELETE FROM cnh_users WHERE username=$1", [incomplete.username]);

    // CRC/truncation, semantic corruption and modified footer must not write.
    for (const invalid of [
      archive.subarray(0, archive.length - 12),
      gzipSync(lines.slice(0, -1).join("")),
      gzipSync(lines.join("").replace('"total_users":1', '"total_users":2')),
      gzipSync(lines.join("").replace("TESTE BACKUP GRANDE", "TESTE BACKUP ALTERADO")),
    ]) {
      await assert.rejects(importCompressedBackup(Readable.from([invalid])));
      assert.equal((await exportBackup()).total_users, 1);
    }
  } finally {
    pool.connect = connect;
    client.release(true);
    await pool.end();
  }
});
