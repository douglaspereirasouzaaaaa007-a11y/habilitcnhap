import { Storage } from "@google-cloud/storage";
import { createHash, randomUUID } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import type { AbuseRow } from "./abuse-cleanup-policy";

// Replit sidecar authentication; never export archives through public storage.
const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: "http://127.0.0.1:1106/token",
    type: "external_account",
    credential_source: {
      url: "http://127.0.0.1:1106/credential",
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export function cleanupBackupFile(backupId: string) {
  if (!/^[a-f0-9-]{36}\.json\.gz$/i.test(backupId)) throw new Error("Backup inválido.");
  const privateDir = process.env.PRIVATE_OBJECT_DIR ?? "";
  const match = privateDir.match(/^\/([^/]+)\/(.+?)\/?$/);
  if (!match) throw new Error("Armazenamento privado não configurado; limpeza bloqueada.");
  return objectStorageClient.bucket(match[1]).file(`${match[2]}/cnh-abuse-cleanup/${backupId}`);
}

export async function writeVerifiedCleanupBackup(rows: AbuseRow[], actor: string): Promise<string> {
  const backupId = `${randomUUID()}.json.gz`;
  const file = cleanupBackupFile(backupId);
  const bytes = await promisify(gzip)(Buffer.from(JSON.stringify({
    schema: 1, policy: "lula-22-empty-documents-only",
    created_at: new Date().toISOString(), actor, rows,
  })));
  const digest = createHash("sha256").update(bytes).digest("hex");
  try {
    await file.save(bytes, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentType: "application/gzip",
        metadata: { sha256: digest, row_count: String(rows.length) },
      },
    });
    // Verify a read of the actual persisted object, not merely a successful PUT.
    const [saved] = await file.download();
    if (createHash("sha256").update(saved).digest("hex") !== digest) {
      throw new Error("Falha na conferência do backup");
    }
  } catch (error) {
    // Cloud SDK errors can include credential-bearing HTTP configuration.
    // Never propagate that object into structured application logs.
    const suspended = error instanceof Error && /App Storage service suspended/i.test(error.message);
    throw new Error(suspended
      ? "App Storage service suspended; limpeza bloqueada sem excluir o lote."
      : "Backup privado não pôde ser confirmado; limpeza bloqueada sem excluir o lote.");
  }
  return backupId;
}
