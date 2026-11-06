import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { pool } from "@workspace/db";
import { BackupError, imageFields, restoreBackupRows, validateBackup } from "./backups";
import { cropPdfBase64 } from "./pdfCrop";
import { logger } from "./logger";

type Row = Record<string, any>;

// Bounded per-record decoding, including when a malformed file omits newlines.
export async function* backupLines(source: AsyncIterable<Buffer>): AsyncGenerator<string> {
  let pending: Buffer[] = [], size = 0;
  for await (const chunk of source) {
    let start = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, end);
      size += piece.length;
      yield Buffer.concat([...pending, piece], size).toString("utf8");
      pending = []; size = 0; start = end + 1;
    }
    const piece = chunk.subarray(start);
    if (piece.length) { pending.push(piece); size += piece.length; }
  }
  if (size) throw new BackupError("Arquivo incompleto: término de registro ausente.");
}

function encodeLine(value: unknown): string {
  return JSON.stringify(value) + "\n";
}

// Never fetch arbitrary URLs from backup data (SSRF). Inline existing local
// uploads so the archive does not depend on the source machine or its domain.
async function inlineLocalAsset(value: unknown, mime: string): Promise<unknown> {
  if (typeof value !== "string" || !value || value.startsWith("data:")) return value;
  let pathname = value;
  if (/^https?:\/\//i.test(value)) pathname = new URL(value).pathname;
  if (!pathname.startsWith("/api/storage/")) {
    if (/^https?:\/\//i.test(value)) throw new BackupError("Há um arquivo externo não incorporado. Salve o arquivo no cadastro antes de exportar.");
    return value;
  }
  const root = path.resolve(process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads");
  const relative = decodeURIComponent(pathname.slice("/api/storage/".length).split("?")[0]);
  const full = path.resolve(root, relative);
  if (!full.startsWith(root + path.sep)) throw new BackupError("Caminho de arquivo inválido no cadastro.");
  try {
    return `data:${mime};base64,${(await readFile(full)).toString("base64")}`;
  } catch {
    throw new BackupError("Um arquivo referenciado não está disponível. O backup não foi concluído.");
  }
}

async function portableUser(input: Row, template: Row | null): Promise<Row> {
  const row = { ...input };
  let recovered: Row | undefined;
  for (const key of imageFields) {
    if (!row[key] || row[key].startsWith("data:")) continue;
    try { row[key] = await inlineLocalAsset(row[key], "image/png"); }
    catch {
      if (!row.pdf_base64) throw new BackupError("Uma imagem referenciada não está disponível e não há PDF para recuperá-la.");
      recovered ??= await cropPdfBase64(row.pdf_base64, template);
      row[key] = recovered[key];
    }
  }
  row.foto_condutor = await inlineLocalAsset(row.foto_condutor, "image/jpeg");
  if (Array.isArray(row.veiculos)) {
    row.veiculos = await Promise.all(row.veiculos.map(async (vehicle: Row) => ({
      ...vehicle, crlv_url: await inlineLocalAsset(vehicle.crlv_url, "application/pdf"),
    })));
  }
  // Export must never claim success for an archive the importer cannot restore.
  return validateBackup({ users: [JSON.parse(JSON.stringify(row))] }, true).users[0];
}

// A database cursor + gzip + HTTP backpressure avoids SELECT * for all records
// and avoids Express JSON.stringify creating a second multi-hundred-MB copy.
export async function* exportBackupLines(options?: { userId: string; onRevision?: (revision: string) => void }): AsyncGenerator<string> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await client.query("SELECT * FROM cnh_crop_template WHERE is_active=true ORDER BY created_at DESC LIMIT 1");
    const template = validateBackup({ users: [], crop_template: result.rows[0] ?? null }).template;
    let single: Row | undefined;
    let revision: string | undefined;
    if (options) {
      const selected = await client.query(
        `SELECT u.*, ${backupRevisionSql} AS backup_revision FROM cnh_users u WHERE id=$1`, [options.userId],
      );
      if (!selected.rows.length) throw new BackupError("Cadastro removido durante o backup. Execute novamente para atualizar a pasta.");
      single = selected.rows[0];
      revision = single!.backup_revision;
      delete single!.backup_revision;
      options.onRevision?.(revision!);
    }
    const hash = createHash("sha256");
    const header = encodeLine({
      type: "header", format: "cnh-backup", version: 5, exported_at: new Date().toISOString(),
      crop_template: options ? null : template, user_id: options?.userId, revision,
    });
    hash.update(header);
    yield header;
    if (!options) await client.query("DECLARE backup_cursor NO SCROLL CURSOR FOR SELECT * FROM cnh_users ORDER BY created_at, id");
    let count = 0;
    while (true) {
      const batch = options ? { rows: count === 0 ? [single!] : [] } : await client.query("FETCH FORWARD 1 FROM backup_cursor");
      if (!batch.rows.length) break;
      const line = encodeLine({ type: "user", user: await portableUser(batch.rows[0], template) });
      hash.update(line); count++;
      yield line;
    }
    if (!options) await client.query("CLOSE backup_cursor");
    await client.query("COMMIT");
    yield encodeLine({ type: "end", total_users: count, sha256: hash.digest("hex") });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function importCompressedBackup(source: Readable) {
  const dir = await mkdtemp(path.join(tmpdir(), "cnh-restore-"));
  const staging = path.join(dir, "validated.ndjson");
  let template: Row | null = null, count = 0, ended = false, headerSeen = false;
  const hash = createHash("sha256");
  try {
    // Only validated rows enter the private temporary staging file. No DB writes
    // happen until gzip CRC, count, checksum and every record have passed.
    await pipeline(
      source, createGunzip(),
      async function* (input) {
        for await (const line of backupLines(input)) {
          let item: Row;
          try { item = JSON.parse(line); } catch { throw new BackupError("Backup inválido ou incompleto."); }
          if (!item || typeof item !== "object" || ended) throw new BackupError("Estrutura de backup inválida.");
          if (!headerSeen) {
            if (item.type !== "header" || item.format !== "cnh-backup" || item.version !== 5) throw new BackupError("Formato de backup não suportado.");
            template = validateBackup({ users: [], crop_template: item.crop_template }).template;
            hash.update(line + "\n"); headerSeen = true;
          } else if (item.type === "user") {
            const row = validateBackup({ users: [item.user] }, true).users[0];
            hash.update(line + "\n"); count++;
            yield encodeLine(row);
          } else if (item.type === "end") {
            if (item.total_users !== count || item.sha256 !== hash.digest("hex")) throw new BackupError("Backup incompleto ou alterado: integridade inválida.");
            ended = true;
          } else throw new BackupError("Registro de backup desconhecido.");
        }
        if (!ended) throw new BackupError("Backup incompleto: confirmação final ausente.");
      },
      createWriteStream(staging, { mode: 0o600 }),
    );
    async function* rows() {
      for await (const line of backupLines(createReadStream(staging))) yield JSON.parse(line);
    }
    return await restoreBackupRows(rows(), template);
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("Não foi possível ler ou restaurar o backup compactado. Nenhuma alteração foi salva. Verifique se o arquivo está completo.");
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {
      logger.warn({ error_type: "backup-temp-cleanup" }, "Falha ao remover arquivo temporário de restauração");
    });
  }
}

// PostgreSQL tuple version changes on every UPDATE, even legacy writes that do
// not maintain updated_at. No PDF/image columns are read for the daily catalog.
export const backupRevisionSql = "md5(u.id::text || ':' || u.xmin::text || ':' || u.ctid::text || ':' || u.updated_at::text)";

export async function backupCatalog(after?: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const source = await client.query("SELECT md5(id::text) AS source_id FROM admin_users ORDER BY created_at,id LIMIT 1");
    const page = await client.query(
      `SELECT u.id, ${backupRevisionSql} AS revision FROM cnh_users u
       WHERE ($1::uuid IS NULL OR u.id > $1::uuid) ORDER BY u.id LIMIT 100`, [after ?? null],
    );
    const total = await client.query("SELECT count(*)::text AS total FROM cnh_users");
    const matrix = await client.query("SELECT * FROM cnh_crop_template WHERE is_active=true ORDER BY created_at DESC LIMIT 1");
    const template = validateBackup({ users: [], crop_template: matrix.rows[0] ?? null }).template;
    await client.query("COMMIT");
    return {
      source_id: source.rows[0]?.source_id, total: Number(total.rows[0].total),
      entries: page.rows, next: page.rows.length === 100 ? page.rows.at(-1).id : null,
      crop_template: template,
    };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
