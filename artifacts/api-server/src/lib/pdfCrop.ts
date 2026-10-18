/**
 * pdfCrop.ts — Processamento server-side de PDF de CNH
 *
 * Pipeline: pdftoppm (Poppler) renderiza o PDF → ImageMagick "magick" recorta,
 * rotaciona e comprime cada região.
 *
 * IMPORTANTE — resolução de binários em produção:
 * Em produção (autoscale) o Node.js NÃO herda o PATH do Nix. Os binários são
 * resolvidos em 3 etapas:
 *   1. `which` no PATH atual (funciona em dev)
 *   2. busca direta em /nix/store por nome de pacote (funciona em produção)
 *   3. fallback para nome bruto (vai lançar ENOENT se não encontrar)
 */

import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const execFileAsync = promisify(execFile);

// ── Resolução dos binários ──────────────────────────────────────────────────

/**
 * Busca um binário no /nix/store sem precisar de PATH.
 * Filtra pelos diretórios que contêm o nome do pacote (rápido, não itera tudo).
 */
function searchNixStore(binary: string, pkgHint: string): string | null {
  try {
    const NIX_STORE = "/nix/store";
    const entries = fs.readdirSync(NIX_STORE);

    // 1. Pacotes que contêm o hint (ex: "poppler", "imagemagick")
    const candidates = entries.filter(d => d.includes(pkgHint));
    for (const pkg of candidates) {
      const binPath = path.join(NIX_STORE, pkg, "bin", binary);
      try { fs.accessSync(binPath, fs.constants.X_OK); return binPath; } catch { /* skip */ }
    }

    // 2. replit-runtime-path: agregador de symlinks — inclui todos os binários
    const rtp = entries.filter(d => d.includes("replit-runtime-path"));
    for (const pkg of rtp) {
      const binPath = path.join(NIX_STORE, pkg, "bin", binary);
      try { fs.accessSync(binPath, fs.constants.X_OK); return binPath; } catch { /* skip */ }
    }
  } catch { /* /nix/store inacessível */ }
  return null;
}

function resolveBin(binary: string, pkgHint: string): string {
  // 1. which no PATH atual (funciona em dev onde o shell Nix já está ativo)
  try {
    const r = execFileSync("which", [binary], { encoding: "utf-8", timeout: 5_000 }).trim();
    if (r) { console.log(`[pdfCrop] ${binary} → ${r} (which)`); return r; }
  } catch { /* fallthrough */ }

  // 2. Busca direta no /nix/store (funciona em produção)
  const nixPath = searchNixStore(binary, pkgHint);
  if (nixPath) { console.log(`[pdfCrop] ${binary} → ${nixPath} (nix/store)`); return nixPath; }

  // 3. Nome bruto — vai falhar com ENOENT se o binário não estiver em PATH
  console.warn(`[pdfCrop] AVISO: ${binary} não encontrado — usando nome bruto`);
  return binary;
}

const PDFTOPPM_BIN = resolveBin("pdftoppm", "poppler");
const MAGICK_BIN   = resolveBin("magick", "imagemagick");

// ── Interfaces ──────────────────────────────────────────────────────────────

export interface CropTemplate {
  front_x: number;  front_y: number;  front_w: number;  front_h: number;
  back_x: number;   back_y: number;   back_w: number;   back_h: number;
  detail_x: number; detail_y: number; detail_w: number; detail_h: number;
  qr_x: number;     qr_y: number;     qr_w: number;     qr_h: number;
}

const DEFAULT_TEMPLATE: CropTemplate = {
  front_x: 5,  front_y: 7,    front_w: 41, front_h: 21.5,
  back_x: 5,   back_y: 28.5, back_w: 41, back_h: 21.5,
  detail_x: 5, detail_y: 50.5, detail_w: 41, detail_h: 21.5,
  qr_x: 54.5,  qr_y: 9.5,    qr_w: 36,    qr_h: 26,
};

export interface CroppedImages {
  image_front:  string; // data:image/jpeg;base64,...
  image_back:   string;
  image_detail: string;
  image_qrcode: string;
}

const MAX_DIM = 1200;

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Lê dimensões do PNG diretamente do header IHDR — sem dependência de libs. */
function parsePngDimensions(pngPath: string): { W: number; H: number } {
  const fd = fs.openSync(pngPath, "r");
  try {
    const buf = Buffer.alloc(24);
    fs.readSync(fd, buf, 0, 24, 0);
    return { W: buf.readUInt32BE(16), H: buf.readUInt32BE(20) };
  } finally {
    fs.closeSync(fd);
  }
}

/** Converte porcentagem em pixels, garantindo que a região está dentro da imagem. */
function pixelRegion(W: number, H: number, xPct: number, yPct: number, wPct: number, hPct: number) {
  const left = Math.max(0, Math.min(Math.floor((xPct / 100) * W), W - 2));
  const top  = Math.max(0, Math.min(Math.floor((yPct  / 100) * H), H - 2));
  const w    = Math.max(1, Math.min(Math.floor((wPct / 100) * W), W - left - 1));
  const h    = Math.max(1, Math.min(Math.floor((hPct / 100) * H), H - top  - 1));
  return { left, top, w, h };
}

// ── Função principal ─────────────────────────────────────────────────────────

/**
 * Recebe o PDF em base64 e o template de corte.
 * Retorna as 4 imagens recortadas como data URIs base64 JPEG.
 */
export async function cropPdfBase64(
  pdfBase64: string,
  template?: Partial<CropTemplate> | null,
): Promise<CroppedImages> {
  const t: CropTemplate = { ...DEFAULT_TEMPLATE, ...(template ?? {}) };

  const rawB64 = pdfBase64.startsWith("data:")
    ? pdfBase64.split(",")[1]
    : pdfBase64;

  const pdfBuffer = Buffer.from(rawB64, "base64");
  if (!pdfBuffer.length) throw new Error("PDF base64 resultou em buffer vazio");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cnh-crop-"));

  try {
    // 1. Salvar PDF
    const pdfPath = path.join(tmpDir, "input.pdf");
    fs.writeFileSync(pdfPath, pdfBuffer);

    // 2. Renderizar página 1 com pdftoppm → PNG a 200 DPI
    //    200 DPI → resolução mais próxima do browser (pdfjs @ scale 3-4)
    const outPrefix = path.join(tmpDir, "page");
    await execFileAsync(PDFTOPPM_BIN, [
      "-png", "-r", "200", "-f", "1", "-l", "1",
      pdfPath, outPrefix,
    ], { timeout: 30_000 });

    const pngFile = fs.readdirSync(tmpDir).find(f => f.startsWith("page") && f.endsWith(".png"));
    if (!pngFile) throw new Error("pdftoppm não gerou nenhum PNG");
    const pngPath = path.join(tmpDir, pngFile);

    // 3. Ler dimensões do PNG
    let { W, H } = parsePngDimensions(pngPath);
    console.log(`[pdfCrop] pdftoppm: ${W}x${H}px`);
    if (W <= 2 || H <= 2) throw new Error(`Dimensões inválidas: ${W}x${H}`);

    // 3b. Normalizar orientação: se o PNG ficou landscape (W > H), rotacionar para portrait.
    //     O pdfjs do browser sempre aplica a rotação de página, produzindo um canvas portrait.
    //     Para que as mesmas coordenadas percentuais do template capturem a mesma região
    //     visual, precisamos que o canvas do servidor também seja portrait.
    if (W > H) {
      console.log(`[pdfCrop] PNG landscape (${W}x${H}) — rotacionando 90° para normalizar`);
      const rotatedPath = path.join(tmpDir, "page-rotated.png");
      await execFileAsync(MAGICK_BIN, [
        pngPath, "-rotate", "90", rotatedPath,
      ], { timeout: 15_000 });
      // Substituir o arquivo original pelo rotacionado
      fs.renameSync(rotatedPath, pngPath);
      // Reler dimensões após rotação
      const reDim = parsePngDimensions(pngPath);
      W = reDim.W;
      H = reDim.H;
      console.log(`[pdfCrop] Após rotação: ${W}x${H}px`);
    }

    // 4. Recortar 4 regiões com ImageMagick
    const regions = [
      { name: "front",  ...pixelRegion(W, H, t.front_x,  t.front_y,  t.front_w,  t.front_h),  rotate: 90 },
      { name: "back",   ...pixelRegion(W, H, t.back_x,   t.back_y,   t.back_w,   t.back_h),   rotate: 90 },
      { name: "detail", ...pixelRegion(W, H, t.detail_x, t.detail_y, t.detail_w, t.detail_h), rotate: 90 },
      { name: "qr",     ...pixelRegion(W, H, t.qr_x,     t.qr_y,     t.qr_w,     t.qr_h),     rotate:  0 },
    ];

    const out: Record<string, string> = {};

    for (const r of regions) {
      console.log(`[pdfCrop] ${r.name}: ${r.w}x${r.h}+${r.left}+${r.top} rot=${r.rotate}`);
      const jpegPath = path.join(tmpDir, `${r.name}.jpg`);
      const args = [
        pngPath,
        "-crop", `${r.w}x${r.h}+${r.left}+${r.top}`,
        "+repage",
        ...(r.rotate ? ["-rotate", String(r.rotate)] : []),
        "-resize", `${MAX_DIM}x${MAX_DIM}>`,
        "-quality", "85",
        jpegPath,
      ];
      await execFileAsync(MAGICK_BIN, args, { timeout: 30_000 });
      out[r.name] = `data:image/jpeg;base64,${fs.readFileSync(jpegPath).toString("base64")}`;
    }

    console.log("[pdfCrop] ✓ Crop concluído via pdftoppm + magick");

    return {
      image_front:  out.front,
      image_back:   out.back,
      image_detail: out.detail,
      image_qrcode: out.qr,
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignorar */ }
  }
}
