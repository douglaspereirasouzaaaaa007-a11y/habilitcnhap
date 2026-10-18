/**
 * Local filesystem storage shim — replaces Supabase Storage.
 * Files are stored under /tmp/cnh-uploads/<bucket>/<path>.
 * NOTE: /tmp is ephemeral. pdf_base64 column in DB serves as persistent fallback.
 */
import express, { Router, type IRouter } from "express";
import fs from "node:fs";
import path from "node:path";
import { pool } from "@workspace/db";
import { requireAdmin, rateLimit, validatedPdf } from "../lib/security";

const router: IRouter = Router();

const UPLOADS_ROOT = process.env.UPLOADS_DIR ?? "/tmp/cnh-uploads";
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

function safePath(bucket: string, objectPath: string): string {
  const resolved = path.resolve(UPLOADS_ROOT, bucket, objectPath);
  const base = path.resolve(UPLOADS_ROOT);
  if (!resolved.startsWith(base + path.sep) && resolved !== base) {
    throw new Error("Path traversal detected");
  }
  return resolved;
}

function sendStoredData(res: any, value: unknown, fallbackMime: string, filename?: string): boolean {
  if (typeof value !== "string" || !value) return false;
  if (/^https?:\/\//i.test(value) || value.startsWith("/api/")) {
    res.redirect(value);
    return true;
  }

  const dataMatch = value.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/s);
  const mime = dataMatch?.[1] || fallbackMime;
  const encoded = dataMatch?.[2] ?? value;
  const buffer = Buffer.from(encoded, "base64");
  if (!buffer.length) return false;

  res.setHeader("Content-Type", mime);
  res.setHeader("Cache-Control", "private, max-age=3600");
  if (filename) res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
  res.send(buffer);
  return true;
}

router.get("/storage/cnh-users/:userId/images/:kind", async (req, res): Promise<void> => {
  try {
    const fields: Record<string, string> = {
      front: "image_front",
      back: "image_back",
      detail: "image_detail",
      qrcode: "image_qrcode",
    };
    const field = fields[String(req.params.kind)];
    if (!field) {
      res.status(404).json({ error: "Imagem não encontrada" });
      return;
    }
    const result = await pool.query(`SELECT "${field}" AS value FROM cnh_users WHERE id = $1 LIMIT 1`, [req.params.userId]);
    if (!sendStoredData(res, result.rows[0]?.value, "image/png")) {
      res.status(404).json({ error: "Imagem não encontrada" });
    }
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/storage/cnh-users/:userId/photo", async (req, res): Promise<void> => {
  try {
    const result = await pool.query("SELECT foto_condutor AS value FROM cnh_users WHERE id = $1 LIMIT 1", [req.params.userId]);
    if (!sendStoredData(res, result.rows[0]?.value, "image/jpeg")) {
      res.status(404).json({ error: "Foto não encontrada" });
    }
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/storage/cnh-users/:userId/vehicles/:vehicleKey/crlv", async (req, res): Promise<void> => {
  try {
    const result = await pool.query("SELECT veiculos FROM cnh_users WHERE id = $1 LIMIT 1", [req.params.userId]);
    const vehicles = Array.isArray(result.rows[0]?.veiculos) ? result.rows[0].veiculos : [];
    const key = String(req.params.vehicleKey);
    const vehicle = vehicles.find((item: Record<string, unknown>) => String(item?.id ?? "") === key)
      ?? (key.match(/^legacy-(\d+)$/) ? vehicles[Number(key.replace("legacy-", ""))] : undefined)
      ?? vehicles[Number(key)];
    if (!sendStoredData(res, vehicle?.crlv_url, "application/pdf", "CRLV-e.pdf")) {
      res.status(404).json({ error: "CRLV não encontrado" });
    }
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// List files under a prefix — MUST be before the wildcard GET route
router.get("/storage/:bucket/list", requireAdmin, async (req, res): Promise<void> => {
  try {
    const bucket = Array.isArray(req.params.bucket) ? req.params.bucket[0] : req.params.bucket;
    const prefix = String(req.query.prefix ?? "");
    const dir = safePath(bucket, prefix);
    if (!fs.existsSync(dir)) {
      res.json([]);
      return;
    }
    const entries = fs.readdirSync(dir);
    res.json(entries.map((name) => ({ name })));
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Remove files (POST /storage/:bucket/remove)
router.post("/storage/:bucket/remove", requireAdmin, async (req, res): Promise<void> => {
  try {
    const bucket = Array.isArray(req.params.bucket) ? req.params.bucket[0] : req.params.bucket;
    const { paths } = req.body ?? {};
    if (!Array.isArray(paths)) {
      res.status(400).json({ error: "paths must be an array" });
      return;
    }
    for (const p of paths as string[]) {
      try {
        const full = safePath(bucket, p);
        if (fs.existsSync(full)) fs.unlinkSync(full);
      } catch { /* best-effort */ }
    }
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Authenticate before reading file bytes; cap buffered uploads.
router.put(
  "/storage/:bucket/{*filePath}",
  requireAdmin,
  async (req, res, next) => {
    if (!await rateLimit(req, res, "admin-upload-minute", res.locals.auditActor, 120, 60)) return;
    next();
  },
  express.raw({ type: () => true, limit: "25mb" }),
  async (req, res): Promise<void> => {
    try {
      const bucket = Array.isArray(req.params.bucket) ? req.params.bucket[0] : req.params.bucket;
      const filePath = Array.isArray(req.params.filePath) ? req.params.filePath.join("/") : req.params.filePath;
      if (!filePath) {
        res.status(400).json({ error: "Missing path" });
        return;
      }
      const full = safePath(bucket, filePath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!rawBody.length) {
        res.status(400).json({ error: "Arquivo vazio ou formato inválido" });
        return;
      }
      if (filePath.toLowerCase().endsWith(".pdf")) validatedPdf(rawBody.toString("base64"));
      fs.writeFileSync(full, rawBody);
      res.json({ success: true });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Serve a file — MUST be last (wildcard catch-all)
// Para original.pdf: se não existir em /tmp, tenta servir do DB (pdf_base64 em cnh_users)
router.get("/storage/:bucket/{*filePath}", async (req, res): Promise<void> => {
  try {
    const bucket = Array.isArray(req.params.bucket) ? req.params.bucket[0] : req.params.bucket;
    const filePath = Array.isArray(req.params.filePath) ? req.params.filePath.join("/") : req.params.filePath;
    if (!filePath) {
      res.status(400).json({ error: "Missing path" });
      return;
    }
    const full = safePath(bucket, filePath);

    // Servir do /tmp se existir
    if (fs.existsSync(full)) {
      res.sendFile(full);
      return;
    }

    // Fallback para DB: apenas para arquivos original.pdf do bucket cnh-images
    // URL pattern: cnh-images/{cpf}/original.pdf
    if (bucket === "cnh-images" && filePath.endsWith("/original.pdf")) {
      const cpfClean = filePath.replace("/original.pdf", "").replace(/\D/g, "");
      if (cpfClean) {
        // CPF no DB pode estar formatado (111.222.333-44) ou limpo (11122233344)
        const dbRow = await pool.query(
          "SELECT pdf_base64 FROM cnh_users WHERE translate(cpf, '.-/', '') = $1 AND pdf_base64 IS NOT NULL LIMIT 1",
          [cpfClean]
        );
        if (dbRow.rows[0]?.pdf_base64) {
          const pdfBuf = Buffer.from(dbRow.rows[0].pdf_base64 as string, "base64");
          // Restaurar em /tmp para próximas requisições
          try {
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, pdfBuf);
          } catch { /* best-effort */ }
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader("Content-Disposition", `inline; filename="CNH-e.pdf"`);
          res.send(pdfBuf);
          return;
        }
      }
    }

    res.status(404).json({ error: "Not found" });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
