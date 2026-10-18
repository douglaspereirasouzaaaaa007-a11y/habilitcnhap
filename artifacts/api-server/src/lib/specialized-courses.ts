import { createHmac, timingSafeEqual } from "node:crypto";

export const courseCodes = ["CETPP", "CETCP", "CETVE", "CETCI", "CETE"] as const;
export interface CourseEntry { codigo: string; validade: string | null }

/** An omitted field preserves legacy observations. [] explicitly removes all courses. */
export function normalizeCourses(value: unknown): CourseEntry[] {
  if (!Array.isArray(value) || value.length > courseCodes.length) throw new Error("cursos_especializados deve ser uma lista de até 5 cursos.");
  const seen = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== "object") throw new Error("Curso inválido.");
    const raw = item as Record<string, unknown>;
    const code = typeof raw.codigo === "string" ? raw.codigo.trim().toUpperCase() : "";
    const codigo = code === "MOPP" ? "CETPP" : code;
    if (!courseCodes.includes(codigo as typeof courseCodes[number]) || seen.has(codigo)) throw new Error("Código de curso desconhecido ou repetido.");
    seen.add(codigo);
    let validade: string | null = null;
    if (raw.validade !== undefined && raw.validade !== null && raw.validade !== "") {
      if (typeof raw.validade !== "string") throw new Error("Validade do curso deve ser AAAA-MM-DD ou DD/MM/AAAA.");
      const date = raw.validade.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Validade do curso inválida.");
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error("Validade do curso inválida.");
      validade = date;
    }
    return { codigo, validade };
  });
}

function secret(): string {
  const key = process.env.SESSION_SECRET;
  if (!key || key.length < 32) throw new Error("Proteção de sessão indisponível");
  return key;
}

/** Read-only scope: this token never authorizes admin actions or document writes. */
export function issueCourseToken(userId: string): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Date.now() + 7 * 86400000 })).toString("base64url");
  return `${payload}.${createHmac("sha256", secret()).update(`courses:${payload}`).digest("base64url")}`;
}

export function readCourseToken(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra || !/^[A-Za-z0-9_-]+$/.test(signature)) return null;
  const expected = createHmac("sha256", secret()).update(`courses:${payload}`).digest("base64url");
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof parsed.sub === "string" && typeof parsed.exp === "number" && parsed.exp > Date.now() ? parsed.sub : null;
  } catch { return null; }
}
