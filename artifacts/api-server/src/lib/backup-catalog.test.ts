import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "@workspace/db";
import { backupCatalog, exportBackupLines } from "./backup-transfer";

test("incremental catalog covers more than 10k accounts, changes on legacy UPDATE and exports one exact account", async () => {
  const client = await pool.connect();
  const connect = pool.connect;
  try {
    await client.query("CREATE TEMP TABLE cnh_users (LIKE public.cnh_users INCLUDING ALL)");
    await client.query("CREATE TEMP TABLE cnh_crop_template (LIKE public.cnh_crop_template INCLUDING ALL)");
    await client.query("CREATE TEMP TABLE admin_users (LIKE public.admin_users INCLUDING ALL)");
    const hash = (await client.query("SELECT crypt('synthetic-test-password',gen_salt('bf')) AS hash")).rows[0].hash;
    await client.query("INSERT INTO admin_users(username,password_hash) VALUES ('catalog-test-admin',$1)", [hash]);
    await client.query(`INSERT INTO cnh_users(username,password_hash,cpf,nome)
      SELECT 'synthetic-'||i::text,$1,lpad(i::text,11,'0'),'TESTE SEM DOCUMENTO'
      FROM generate_series(1,10051) i`, [hash]);
    pool.connect = (async () => ({ query: client.query.bind(client), release() {} })) as any;
    let after: string | undefined;
    const ids = new Set<string>();
    let first: any;
    do {
      const page = await backupCatalog(after);
      assert.equal(page.total, 10051);
      assert.ok(page.entries.length <= 100);
      assert.match(page.source_id, /^[a-f0-9]{32}$/);
      for (const entry of page.entries) { assert.ok(!ids.has(entry.id)); ids.add(entry.id); first ??= entry; }
      after = page.next ?? undefined;
    } while (after);
    assert.equal(ids.size, 10051);
    const timestamp = (await client.query("SELECT updated_at FROM cnh_users WHERE id=$1", [first.id])).rows[0].updated_at;
    await client.query("UPDATE cnh_users SET nome='TESTE ALTERADO' WHERE id=$1", [first.id]);
    const changed = (await backupCatalog()).entries.find((entry: any) => entry.id === first.id);
    assert.notEqual(changed.revision, first.revision);
    assert.deepEqual((await client.query("SELECT updated_at FROM cnh_users WHERE id=$1", [first.id])).rows[0].updated_at, timestamp);
    const records = [];
    let headerRevision: string | undefined;
    for await (const line of exportBackupLines({ userId: first.id, onRevision: (value) => { headerRevision = value; } })) records.push(JSON.parse(line));
    assert.equal(records[0].user_id, first.id);
    assert.equal(records[0].revision, headerRevision);
    assert.equal(records[0].crop_template, null);
    assert.equal(records[1].user.nome, "TESTE ALTERADO");
    assert.equal(records[2].total_users, 1);
  } finally {
    pool.connect = connect;
    client.release(true);
    await pool.end();
  }
});
