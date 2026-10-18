import fs from "node:fs";
import path from "node:path";
import type { PoolClient } from "@workspace/db";

// Deliberately narrow: absence of a PDF alone never authorizes deletion.
export const ABUSE_NAME_PATTERN = "^LULA [ÉE] 22([[:space:]]+[0-9]+)?$";
const textDocuments = [
  "pdf_base64", "image_front", "image_back", "image_detail",
  "image_qrcode", "foto_condutor", "qr_code_url",
];
const additionalRecords = [
  "veiculos", "historico_emissoes", "bloqueios_ativos", "pid", "habilitacao_estrangeira",
];
export const ABUSE_PREDICATE = [
  `trim(u.nome) ~* '${ABUSE_NAME_PATTERN}'`,
  ...textDocuments.map(field => `NULLIF(trim(COALESCE(u.${field},'')),'') IS NULL`),
  ...additionalRecords.map(field => `COALESCE(u.${field},'[]'::jsonb) = '[]'::jsonb`),
].join(" AND ");
export const ABUSE_LOCK = 62822222;
export type AbuseRow = Record<string, unknown> & { id: string; cpf: string };

export function hasLocalDocuments(row: AbuseRow): boolean {
  const cpf = String(row.cpf ?? "").replace(/\D/g, "");
  if (!/^\d{11}$/.test(cpf)) return false;
  const root = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
  const directories = [
    path.join(root, "cnh-images", cpf),
    path.join(root, "cnh-images", "demo", row.id),
  ];
  // Protect any local file, not only the expected PDF filename. An unreadable
  // directory throws and stops the batch rather than guessing it is empty.
  return directories.some(dir => fs.existsSync(dir) && fs.readdirSync(dir).length > 0);
}

export type CleanupDependencies = {
  backup: (rows: AbuseRow[]) => Promise<string>;
  hasFiles: (row: AbuseRow) => boolean;
};

export async function cleanupAbuseBatch(
  client: PoolClient,
  cursor: string,
  cutoff: string,
  dependencies: CleanupDependencies,
) {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SET LOCAL lock_timeout = '3s'");
    const selected = await client.query<AbuseRow>(
      `SELECT u.* FROM cnh_users AS u WHERE ${ABUSE_PREDICATE}
       AND u.id > $1::uuid AND u.created_at <= $2::timestamptz
       ORDER BY u.id LIMIT 500 FOR UPDATE SKIP LOCKED`, [cursor, cutoff]);
    const rows = selected.rows;
    const eligible = rows.filter(row => !dependencies.hasFiles(row));
    let deleted = 0;
    let backupId: string | null = null;
    let preserved = rows.length - eligible.length;
    if (eligible.length) {
      // This callback MUST confirm a durable, readable backup before returning.
      // A storage failure aborts the transaction; there is no fallback deletion.
      backupId = await dependencies.backup(eligible);
      if (!backupId) throw new Error("Backup não confirmado; nenhum registro do lote foi excluído.");
      const stillEligible = eligible.filter(row => !dependencies.hasFiles(row));
      preserved += eligible.length - stillEligible.length;
      if (stillEligible.length) {
        const result = await client.query(
          `DELETE FROM cnh_users AS u WHERE u.id = ANY($1::uuid[])
           AND ${ABUSE_PREDICATE} AND u.created_at <= $2::timestamptz RETURNING u.id`,
          [stillEligible.map(row => row.id), cutoff]);
        deleted = result.rowCount ?? 0;
        if (deleted !== stillEligible.length) {
          throw new Error("O lote mudou durante a limpeza; exclusão cancelada.");
        }
      }
    }
    await client.query("COMMIT");
    return {
      cursor: rows.at(-1)?.id ?? cursor, hasMore: rows.length === 500,
      deleted, preserved, backupId,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
