import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { cleanupBackupFile, writeVerifiedCleanupBackup } from "./cleanup-backups";

test("private cloud backup can be persisted, read and verified with synthetic data only", async () => {
  const rows = [{ id: randomUUID(), cpf: "00000000000", nome: "Synthetic backup fixture" }];
  const id = await writeVerifiedCleanupBackup(rows, "test:synthetic-fixture");
  const file = cleanupBackupFile(id);
  try {
    const [bytes] = await file.download();
    const contents = JSON.parse(gunzipSync(bytes).toString());
    assert.deepEqual(contents.rows, rows);
    assert.equal(contents.schema, 1);
    assert.equal(contents.policy, "lula-22-empty-documents-only");
    assert.throws(() => cleanupBackupFile("../original.pdf"));
    assert.throws(() => cleanupBackupFile("https://example.com/private"));
  } finally {
    // Only the synthetic fixture created by this test is removed.
    await file.delete();
  }
});
