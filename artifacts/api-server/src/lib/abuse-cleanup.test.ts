import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pool } from "@workspace/db";
import { cleanupAbuseBatch, hasLocalDocuments, type AbuseRow } from "./abuse-cleanup-policy";

test("real PostgreSQL cleanup protects valid documents, confirms backup first and rolls back failures", async () => {
  const client = await pool.connect();
  const cutoff = new Date().toISOString();
  const initialCursor = "00000000-0000-0000-0000-000000000000";
  try {
    // A connection-local shadow table: no production/development CNHs are modified.
    await client.query(`CREATE TEMP TABLE cnh_users (
      id uuid PRIMARY KEY, cpf text, nome text, created_at timestamptz,
      pdf_base64 text, image_front text, image_back text, image_detail text, image_qrcode text,
      foto_condutor text, qr_code_url text, veiculos jsonb, historico_emissoes jsonb,
      bloqueios_ativos jsonb, pid jsonb, habilitacao_estrangeira jsonb, password_hash text
    )`);
    assert.ok((await client.query("SELECT to_regclass('pg_temp.cnh_users') AS t")).rows[0].t);
    const insert = async (nome = "LULA É 22 12345", extra: Record<string, unknown> = {}) => {
      const row: AbuseRow = {
        id: randomUUID(), cpf: "00000000000", nome,
        created_at: "2026-01-01T00:00:00Z", password_hash: "synthetic-not-a-real-password",
        ...extra,
      };
      const keys = Object.keys(row);
      await client.query(`INSERT INTO pg_temp.cnh_users (${keys.map(k => `"${k}"`).join(",")})
        VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
      return row.id;
    };
    const protectedIds = [
      await insert("Pessoa válida sem PDF"),
      await insert("LULA É 220"),
      await insert("LULA É 22 alguém"),
      await insert("LULA É 22 7", { pdf_base64: "stored PDF" }),
      await insert("LULA É 22 8", { image_front: "legacy URL" }),
      await insert("LULA É 22 9", { image_back: "legacy image" }),
      await insert("LULA É 22 10", { image_detail: "legacy image" }),
      await insert("LULA É 22 11", { image_qrcode: "legacy QR" }),
      await insert("LULA É 22 12", { foto_condutor: "photo" }),
      await insert("LULA É 22 13", { qr_code_url: "QR URL" }),
      await insert("LULA É 22 14", { veiculos: JSON.stringify([{ crlv_url: "stored" }]) }),
      await insert("LULA É 22 15", { historico_emissoes: JSON.stringify([{ document: "stored" }]) }),
      await insert("LULA É 22 16", { bloqueios_ativos: JSON.stringify([{}]) }),
      await insert("LULA É 22 17", { pid: JSON.stringify([{}]) }),
      await insert("LULA É 22 18", { habilitacao_estrangeira: JSON.stringify([{}]) }),
      await insert("LULA É 22 19", { created_at: "2099-01-01T00:00:00Z" }),
    ];
    const fileProtectedId = await insert("LULA É 22 20");
    protectedIds.push(fileProtectedId);
    const targetIds = [
      await insert(), await insert("LULA É 22"), await insert("lula e 22 999"),
    ];
    const archived: AbuseRow[] = [];
    const batch = await cleanupAbuseBatch(client, initialCursor, cutoff, {
      hasFiles: row => row.id === fileProtectedId,
      backup: async rows => {
        archived.push(...structuredClone(rows));
        // Verify deletion has NOT happened yet when the backup is requested.
        assert.equal(Number((await client.query(
          "SELECT count(*) FROM pg_temp.cnh_users WHERE id=ANY($1::uuid[])", [targetIds])).rows[0].count), 3);
        return "synthetic-confirmed-backup";
      },
    });
    assert.equal(batch.deleted, 3);
    assert.equal(batch.preserved, 1);
    assert.deepEqual(archived.map(r => r.id).sort(), targetIds.sort());
    assert.deepEqual((await client.query("SELECT id FROM pg_temp.cnh_users")).rows.map(r => r.id).sort(), protectedIds.sort());
    assert.ok(archived.every(r => r.password_hash === "synthetic-not-a-real-password"));

    const failId = await insert();
    for (const backup of [
      async () => { throw new Error("storage unavailable"); },
      async () => "",
      async () => {
        await client.query("UPDATE pg_temp.cnh_users SET pdf_base64='new document' WHERE id=$1", [failId]);
        return "verified-but-row-changed";
      },
    ]) {
      await assert.rejects(cleanupAbuseBatch(client, initialCursor, cutoff, { hasFiles: () => false, backup }));
      const row = (await client.query("SELECT pdf_base64 FROM pg_temp.cnh_users WHERE id=$1", [failId])).rows[0];
      assert.ok(row);
      assert.equal(row.pdf_base64, null, "failure must roll back the entire transaction");
    }
  } finally {
    await client.query("DROP TABLE IF EXISTS pg_temp.cnh_users");
    client.release();
  }
});

test("batches remain bounded and all synthetic empty candidates are archived before deletion", async () => {
  const client = await pool.connect();
  try {
    await client.query(`CREATE TEMP TABLE cnh_users (
      id uuid PRIMARY KEY, cpf text, nome text, created_at timestamptz,
      pdf_base64 text, image_front text, image_back text, image_detail text, image_qrcode text,
      foto_condutor text, qr_code_url text, veiculos jsonb, historico_emissoes jsonb,
      bloqueios_ativos jsonb, pid jsonb, habilitacao_estrangeira jsonb
    )`);
    await client.query(`INSERT INTO pg_temp.cnh_users (id,cpf,nome,created_at)
      SELECT md5(n::text)::uuid, '00000000000', 'LULA É 22 ' || n, '2026-01-01'::timestamptz
      FROM generate_series(1,1101) AS n`);
    let cursor = "00000000-0000-0000-0000-000000000000";
    let archived = 0;
    let deleted = 0;
    const cutoff = new Date().toISOString();
    while (true) {
      const result = await cleanupAbuseBatch(client, cursor, cutoff, {
        hasFiles: () => false,
        backup: async rows => {
          assert.ok(rows.length <= 500);
          archived += rows.length;
          return `synthetic-backup-${archived}`;
        },
      });
      cursor = result.cursor;
      deleted += result.deleted;
      if (!result.hasMore) break;
    }
    assert.equal(archived, 1101);
    assert.equal(deleted, 1101);
    assert.equal(Number((await client.query("SELECT count(*) FROM pg_temp.cnh_users")).rows[0].count), 0);
  } finally {
    await client.query("DROP TABLE IF EXISTS pg_temp.cnh_users");
    client.release();
  }
});

test("any local file protects the record, including nonstandard legacy PDF filenames", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "synthetic-cnh-cleanup-"));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  try {
    const row = { id: randomUUID(), cpf: "000.000.000-00" };
    assert.equal(hasLocalDocuments(row), false);
    const dir = path.join(root, "cnh-images", "00000000000");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "legacy-document.pdf"), "%PDF-synthetic");
    assert.equal(hasLocalDocuments(row), true);
  } finally {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test.after(() => pool.end());
