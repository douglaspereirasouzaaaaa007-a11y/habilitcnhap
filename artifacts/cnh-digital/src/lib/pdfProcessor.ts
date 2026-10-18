import * as pdfjsLib from 'pdfjs-dist';
// Bundle the worker locally via Vite (?url) for reliability.
// Avoids dependency on external CDNs that may be blocked or version-mismatched.
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface CropCoordinates {
  front_x: number; front_y: number; front_w: number; front_h: number;
  back_x: number; back_y: number; back_w: number; back_h: number;
  detail_x: number; detail_y: number; detail_w: number; detail_h: number;
  qr_x: number; qr_y: number; qr_w: number; qr_h: number;
}

const DEFAULT_COORDS: CropCoordinates = {
  front_x: 5, front_y: 7, front_w: 41, front_h: 21.5,
  back_x: 5, back_y: 28.5, back_w: 41, back_h: 21.5,
  detail_x: 5, detail_y: 50.5, detail_w: 41, detail_h: 21.5,
  qr_x: 54.5, qr_y: 9.5, qr_w: 36, qr_h: 26,
};

async function renderPage(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
  scale: number,
  requireContent = true
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  (ctx as any).imageSmoothingQuality = 'high';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.render({ canvasContext: ctx, viewport } as any).promise;
  if (requireContent && !canvasHasVisualContent(canvas)) {
    throw new Error(`Renderização vazia/escura em scale ${scale}`);
  }
  return canvas;
}

function canvasHasVisualContent(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 2 || canvas.height < 2) return false;

  const steps = 18;
  let min = 255;
  let max = 0;
  let veryDark = 0;
  let veryLight = 0;
  let total = 0;

  for (let y = 1; y <= steps; y++) {
    for (let x = 1; x <= steps; x++) {
      const px = Math.min(canvas.width - 1, Math.round((canvas.width * x) / (steps + 1)));
      const py = Math.min(canvas.height - 1, Math.round((canvas.height * y) / (steps + 1)));
      const data = ctx.getImageData(px, py, 1, 1).data;
      const luma = data[0] * 0.299 + data[1] * 0.587 + data[2] * 0.114;
      min = Math.min(min, luma);
      max = Math.max(max, luma);
      if (luma < 8) veryDark++;
      if (luma > 247) veryLight++;
      total++;
    }
  }

  const dynamicRange = max - min;
  if (veryDark / total > 0.96 || veryLight / total > 0.985) return false;
  return dynamicRange > 12;
}

/**
 * Clamp crop region to stay within canvas bounds and ensure minimum 1px dimension.
 */
function clampRegion(
  sx: number, sy: number, sw: number, sh: number,
  canvasW: number, canvasH: number
): { sx: number; sy: number; sw: number; sh: number } {
  // Clamp start to valid range
  let x = Math.max(0, Math.min(sx, canvasW - 1));
  let y = Math.max(0, Math.min(sy, canvasH - 1));
  // Clamp dimensions so they don't exceed canvas
  let w = Math.max(1, Math.min(sw, canvasW - x));
  let h = Math.max(1, Math.min(sh, canvasH - y));
  return { sx: x, sy: y, sw: w, sh: h };
}

function cropAndRotate(
  source: HTMLCanvasElement,
  sx: number, sy: number, sw: number, sh: number,
  rotateDeg: number
): HTMLCanvasElement {
  // Clamp to source bounds
  const clamped = clampRegion(sx, sy, sw, sh, source.width, source.height);
  sx = clamped.sx;
  sy = clamped.sy;
  sw = clamped.sw;
  sh = clamped.sh;

  const out = document.createElement('canvas');

  if (rotateDeg === 90 || rotateDeg === 270) {
    out.width = sh;
    out.height = sw;
  } else {
    out.width = sw;
    out.height = sh;
  }

  const ctx = out.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = true;
  (ctx as any).imageSmoothingQuality = 'high';

  if (rotateDeg === 90) {
    ctx.translate(sh, 0);
    ctx.rotate(Math.PI / 2);
  } else if (rotateDeg === 180) {
    ctx.translate(sw, sh);
    ctx.rotate(Math.PI);
  } else if (rotateDeg === 270) {
    ctx.translate(0, sw);
    ctx.rotate(-Math.PI / 2);
  }

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      // PNG lossless para preservar nitidez máxima dos recortes
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else {
          try {
            const dataUrl = canvas.toDataURL('image/png');
            const byteString = atob(dataUrl.split(',')[1]);
            const ab = new ArrayBuffer(byteString.length);
            const ia = new Uint8Array(ab);
            for (let i = 0; i < byteString.length; i++) {
              ia[i] = byteString.charCodeAt(i);
            }
            resolve(new Blob([ab], { type: 'image/png' }));
          } catch {
            reject(new Error('Failed to convert canvas to blob'));
          }
        }
      }, 'image/png');
    } catch {
      reject(new Error('Canvas toBlob not supported'));
    }
  });
}

function getHighQualityScaleAttempts(pdf: pdfjsLib.PDFDocumentProxy): number[] {
  const firstPageSize = pdf.numPages > 0 ? { width: 595, height: 842 } : { width: 595, height: 842 };
  const dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  // A CNH chega como imagem dentro de um PDF A4. Renderizar acima de ~4096px no lado maior
  // apenas aumenta artificialmente o bitmap e em vários WebViews vira canvas preto/branco.
  // 4096px preserva a qualidade real do PDF e funciona em praticamente todos os celulares.
  const safeLongSide = isMobile ? 4096 : 4600;
  const naturalScale = safeLongSide / Math.max(firstPageSize.width, firstPageSize.height);
  const preferred = Math.min(isMobile ? 4.9 : 5.5, Math.max(4.25, naturalScale, dpr >= 3 ? 4.75 : 4.5));
  return Array.from(new Set([
    Number(preferred.toFixed(2)),
    4.75,
    4.5,
    4.25,
    4,
    3.5,
    3,
    2.5,
    2,
  ].filter((s) => s > 0)));
}

export async function renderPdfPreview(file: File | Blob): Promise<{ page1: string; page2: string | null }> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  const canvas1 = await renderPage(pdf, 1, 2, false);
  const page1 = canvas1.toDataURL('image/png');
  let page2: string | null = null;
  if (pdf.numPages >= 2) {
    const canvas2 = await renderPage(pdf, 2, 2, false);
    page2 = canvas2.toDataURL('image/png');
  }
  return { page1, page2 };
}

export async function processPdf(
  file: File | Blob,
  onProgress?: (percent: number, text: string) => void,
  coords?: CropCoordinates
): Promise<Blob[]> {
  const c = coords || DEFAULT_COORDS;

  onProgress?.(5, 'Carregando PDF...');
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

  onProgress?.(10, 'Renderizando página 1...');

  // Alta qualidade real, sem canvas gigante: evita imagens pretas/brancas e mantém nitidez do PDF.
  const scaleAttempts = getHighQualityScaleAttempts(pdf);

  let page1Canvas: HTMLCanvasElement | null = null;
  let lastErr: unknown = null;
  for (const s of scaleAttempts) {
    try {
      page1Canvas = await renderPage(pdf, 1, s);
      console.log(`[pdfProcessor] Rendered at scale=${s} -> ${page1Canvas.width}x${page1Canvas.height}`);
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[pdfProcessor] Render falhou em scale=${s}, tentando menor...`, err);
    }
  }
  // Last-resort fallback: render at low scale without the empty-content check.
  // Some PDFs render correctly but fail our pixel sampling heuristic.
  if (!page1Canvas) {
    for (const s of [2, 1.5, 1]) {
      try {
        page1Canvas = await renderPage(pdf, 1, s, false);
        console.log(`[pdfProcessor] Fallback render at scale=${s} (no content check)`);
        break;
      } catch (err) {
        lastErr = err;
      }
    }
  }
  if (!page1Canvas) throw (lastErr instanceof Error ? lastErr : new Error('Falha ao renderizar PDF'));

  const h = page1Canvas.height;
  const w = page1Canvas.width;
  console.log(`[pdfProcessor] Canvas size: ${w}x${h}`);

  const sections = [
    { x: c.front_x, y: c.front_y, w: c.front_w, h: c.front_h, label: 'frente' },
    { x: c.back_x, y: c.back_y, w: c.back_w, h: c.back_h, label: 'verso' },
    { x: c.detail_x, y: c.detail_y, w: c.detail_w, h: c.detail_h, label: 'detalhes' },
  ];

  const blobs: Blob[] = [];
  for (let i = 0; i < 3; i++) {
    const s = sections[i];
    onProgress?.(20 + i * 15, `Recortando ${s.label}...`);
    const sx = Math.round(w * s.x / 100);
    const sy = Math.round(h * s.y / 100);
    const sw = Math.round(w * s.w / 100);
    const sh = Math.round(h * s.h / 100);
    const cropped = cropAndRotate(page1Canvas, sx, sy, sw, sh, 90);
    if (!canvasHasVisualContent(cropped)) throw new Error(`Recorte ${s.label} ficou em branco/sem conteúdo`);
    const blob = await canvasToBlob(cropped);
    if (!blob || blob.size < 200) throw new Error(`Recorte ${s.label} ficou vazio`);
    blobs.push(blob);
  }

  onProgress?.(70, 'Recortando QR Code...');
  const qsx = Math.round(w * c.qr_x / 100);
  const qsy = Math.round(h * c.qr_y / 100);
  const qsw = Math.round(w * c.qr_w / 100);
  const qsh = Math.round(h * c.qr_h / 100);
  const qrCropped = cropAndRotate(page1Canvas, qsx, qsy, qsw, qsh, 0);
  if (!canvasHasVisualContent(qrCropped)) throw new Error('Recorte QR ficou em branco/sem conteúdo');
  const qrBlob = await canvasToBlob(qrCropped);
  if (!qrBlob || qrBlob.size < 200) throw new Error('Recorte QR ficou vazio');
  blobs.push(qrBlob);

  onProgress?.(90, 'Imagens prontas!');
  return blobs;
}
