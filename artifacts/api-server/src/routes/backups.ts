import { Router, type IRouter } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireAdmin } from "../lib/security";
import { BackupError } from "../lib/backups";
import { exportBackupLines, importCompressedBackup, backupCatalog } from "../lib/backup-transfer";

const router: IRouter = Router();
// Bound expensive transfers per process without retaining private archives.
let busy = false;
router.use("/backups", requireAdmin, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (busy) {
    res.status(409).json({ success: false, error: "Há outro backup em andamento. Aguarde e tente novamente." });
    return;
  }
  busy = true;
  let released = false;
  const release = () => {
    if (!released && !res.locals.backupProcessing) { busy = false; released = true; }
  };
  res.locals.releaseBackup = release;
  res.once("finish", release);
  res.once("close", release);
  next();
});

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
router.get("/backups/catalog", async (req, res): Promise<void> => {
  const after = req.query.after;
  if (after !== undefined && (typeof after !== "string" || !uuid.test(after))) {
    res.status(400).json({ success: false, error: "Cursor de backup inválido." }); return;
  }
  res.json({ success: true, ...await backupCatalog(after as string | undefined) });
});

router.get(["/backups/export", "/backups/users/:id"], async (req, res): Promise<void> => {
  const userId = req.params.id ? String(req.params.id) : undefined;
  if (userId && !uuid.test(userId)) {
    res.status(400).json({ success: false, error: "Identificador de cadastro inválido." }); return;
  }
  res.locals.backupProcessing = true;
  res.setHeader("Content-Type", "application/gzip");
  res.setHeader("Content-Disposition", `attachment; filename="backup-cnh-${new Date().toISOString().slice(0, 10)}.cnh.gz"`);
  res.setHeader("X-Accel-Buffering", "no");
  async function* records() {
    try { yield* exportBackupLines(userId ? { userId, onRevision: (revision) => res.setHeader("X-Backup-Revision", revision) } : undefined); }
    catch (error) {
      req.log.warn({ error_type: error instanceof BackupError ? "invalid-backup-data" : "export-failed" }, "Exportação não concluída");
      yield JSON.stringify({
        type: "error", error: error instanceof BackupError ? error.message : "Não foi possível concluir a exportação. Tente novamente.",
      }) + "\n";
    }
  }
  try {
    await pipeline(Readable.from(records()), createGzip({ level: 1 }), res);
  } catch (error) {
    req.log.warn({ error_type: error instanceof BackupError ? "invalid-backup-data" : "transfer-interrupted" }, "Exportação não concluída");
    // pipeline closes the response on error; the client must not save it as success.
    if (!res.destroyed) res.destroy();
  } finally {
    res.locals.backupProcessing = false;
    res.locals.releaseBackup();
  }
});

// Mounted before express.json. Upload the compressed bytes, not base64/JSON.
router.post("/backups/import", async (req, res): Promise<void> => {
  res.locals.backupProcessing = true;
  let dir: string | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  try {
    dir = await mkdtemp(path.join(tmpdir(), "cnh-upload-"));
    const file = path.join(dir, "upload.gz");
    await pipeline(req, createWriteStream(file, { mode: 0o600 }));
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Accel-Buffering", "no");
    // Whitespace is valid before JSON, and keeps slow validations from looking
    // like a dead request. The final success flag is authoritative, not HTTP 200.
    res.write(" ");
    heartbeat = setInterval(() => { if (!res.destroyed) res.write(" "); }, 2000);
    const result = await importCompressedBackup(createReadStream(file));
    res.end(JSON.stringify({ success: true, ...result }));
  } catch (error) {
    req.log.warn({ error_type: error instanceof BackupError ? "invalid-backup" : "restore-failed" }, "Restauração não concluída");
    if (!res.destroyed) {
      if (!res.headersSent) res.status(422).type("json");
      res.end(JSON.stringify({ success: false, error: error instanceof BackupError ? error.message : "Falha na restauração. Nenhuma alteração foi salva." }));
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    res.locals.backupProcessing = false;
    res.locals.releaseBackup();
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {
      req.log.warn({ error_type: "backup-upload-cleanup" }, "Falha ao remover upload temporário");
    });
  }
});

export default router;
