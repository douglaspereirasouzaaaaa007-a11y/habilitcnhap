import { supabase } from "@/integrations/supabase/client";

const DEMO_CPF_CLEAN = "12345678910";
const DEMO_DURATION_MS = 30 * 60 * 1000;

export type UserLike = {
  id?: string | null;
  cpf?: string | null;
  username?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  image_front?: string | null;
  image_back?: string | null;
  image_detail?: string | null;
  image_qrcode?: string | null;
};

export const CNH_IMAGE_FIELDS = ["image_front", "image_back", "image_detail", "image_qrcode"] as const;

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function cleanCpf(value?: string | null): string {
  return (value ?? "").replace(/\D/g, "");
}

export function isDemoUser(user?: UserLike | null): boolean {
  return cleanCpf(user?.cpf || user?.username) === DEMO_CPF_CLEAN;
}

export function getPrimaryStoragePath(user?: UserLike | null): string {
  const cpfClean = cleanCpf(user?.cpf || user?.username);
  if (!cpfClean) return "";
  if (isDemoUser(user) && user?.id) return `demo/${user.id}`;
  return cpfClean;
}

export function getStoragePathCandidates(user?: UserLike | null): string[] {
  if (isDemoUser(user)) {
    // Fluxo principal da demo: caminho isolado por id. Fallback: a API
    // externa persiste o PDF original pelo CPF; isso recupera a demo caso
    // algum recorte ainda esteja ausente, sem mudar os caminhos das CNHs normais.
    return [...new Set([
      getPrimaryStoragePath(user),
      cleanCpf(user?.cpf || user?.username),
    ].filter(Boolean))];
  }

  return [...new Set([getPrimaryStoragePath(user), cleanCpf(user?.cpf || user?.username)].filter(Boolean))];
}

export function getEffectiveExpiresAt(user?: UserLike | null): Date | null {
  const explicitExpiry = parseDate(user?.expires_at);
  if (!isDemoUser(user)) return explicitExpiry;

  const createdAt = parseDate(user?.created_at);
  const demoExpiry = createdAt ? new Date(createdAt.getTime() + DEMO_DURATION_MS) : null;

  if (explicitExpiry && demoExpiry) {
    return explicitExpiry.getTime() < demoExpiry.getTime() ? explicitExpiry : demoExpiry;
  }

  return demoExpiry ?? explicitExpiry;
}

function imageBelongsToCurrentUser(url: string | null | undefined, user?: UserLike | null): boolean {
  if (!url) return false;
  if (!isDemoUser(user)) return true;
  // Os recortes de demo são retornados diretamente pelo login como base64.
  // Eles acabaram de vir do registro autenticado da própria sessão e não
  // dependem do caminho temporário de storage /demo/<id>/.
  if (url.startsWith("data:image/")) return true;
  if (!user?.id) return false;
  return url.includes(`/demo/${user.id}/`) || url.includes(`/cnh-users/${user.id}/`);
}

export function hasProcessedImages(user?: UserLike | null): boolean {
  // Todas as 4 imagens devem existir — getCnhImageUrls filtra os nulos,
  // então [].every() seria true para usuários sem imagens. Verificamos os 4 campos diretamente.
  const raw = [user?.image_front, user?.image_back, user?.image_detail, user?.image_qrcode];
  if (raw.some((url) => !url)) return false;
  return (raw as string[]).every((url) => imageBelongsToCurrentUser(url, user));
}

export function getCnhImageUrls(user?: UserLike | null): string[] {
  return [user?.image_front, user?.image_back, user?.image_detail, user?.image_qrcode]
    .filter((url): url is string => Boolean(url));
}

function stripCacheQuery(url: string): string {
  return url.replace(/[?&](t|v)=\d+.*$/, "");
}

async function warmBrowserCache(url: string): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window) || typeof fetch === "undefined") return;
  try {
    const cache = await caches.open("cnh-images-v1");
    const cached = await cache.match(url);
    if (cached) return;
    const response = await fetch(url, { cache: "reload", mode: "cors", credentials: "omit" });
    if (response.ok) await cache.put(url, response.clone());
  } catch {
    // Cache API is an optimization only; <img> preload below is the source of truth.
  }
}

async function imageBlobHasVisualContent(blob: Blob): Promise<boolean | null> {
  if (typeof document === "undefined") return null;
  try {
    const bitmap = typeof createImageBitmap === "function" ? await createImageBitmap(blob) : null;
    const canvas = document.createElement("canvas");
    let width = bitmap?.width || 0;
    let height = bitmap?.height || 0;
    let img: HTMLImageElement | null = null;

    if (!bitmap) {
      const url = URL.createObjectURL(blob);
      try {
        img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("Imagem inválida"));
          image.src = url;
        });
        width = img.naturalWidth;
        height = img.naturalHeight;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (width < 80 || height < 80) return false;

    canvas.width = Math.min(96, width);
    canvas.height = Math.min(96, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
    } else if (img) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let min = 255;
    let max = 0;
    let dark = 0;
    let light = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4 * 12) {
      const luma = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      min = Math.min(min, luma);
      max = Math.max(max, luma);
      if (luma < 8) dark++;
      if (luma > 247) light++;
      count++;
    }
    if (count === 0) return false;
    if (dark / count > 0.96 || light / count > 0.985) return false;
    return max - min > 12;
  } catch {
    return null;
  }
}

export async function validateImageUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: "reload", mode: "cors", credentials: "omit" });
    if (!response.ok) return false;
    const blob = await response.blob();
    if (blob.size < 1024 || !blob.type.includes("image")) return false;
    const visual = await imageBlobHasVisualContent(blob);
    return visual !== false;
  } catch {
    return false;
  }
}

export async function preloadImage(url: string, timeoutMs = 10000): Promise<string> {
  const candidates = [...new Set([url, stripCacheQuery(url)])];

  for (const candidate of candidates) {
    try {
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error("Tempo esgotado"));
        }, timeoutMs);
        img.onload = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        };
        img.onerror = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(new Error("Falha ao carregar imagem"));
        };
        img.src = candidate;
      });
      return candidate;
    } catch {
      // Tenta o próximo candidato (sem cache-busting)
    }
  }

  throw new Error("Não foi possível carregar a imagem da CNH");
}

export async function preloadCnhImages(
  user?: UserLike | null,
  acceptsUrl: (url: string) => boolean = () => true
): Promise<string[]> {
  const urls = getCnhImageUrls(user).filter(acceptsUrl);
  if (urls.length !== 4) throw new Error("CNH ainda não possui 4 imagens salvas");
  return Promise.all(urls.map((url) => preloadImage(url)));
}

export async function validateCnhImageSet(
  user?: UserLike | null,
  acceptsUrl: (url: string) => boolean = () => true
): Promise<boolean> {
  const urls = getCnhImageUrls(user).filter(acceptsUrl);
  if (urls.length !== 4) return false;
  const results = await Promise.all(urls.map((url) => validateImageUrl(url)));
  return results.every(Boolean);
}

export async function downloadOriginalPdf(user?: UserLike | null): Promise<{ data: Blob | null; path: string | null; error: Error | null }> {
  let lastError: Error | null = null;

  for (const basePath of getStoragePathCandidates(user)) {
    const objectPath = `${basePath}/original.pdf`;
    const { data, error } = await supabase.storage.from("cnh-images").download(objectPath);

    if (data) return { data, path: objectPath, error: null };
    if (error) lastError = new Error(error.message);
  }

  return { data: null, path: null, error: lastError };
}