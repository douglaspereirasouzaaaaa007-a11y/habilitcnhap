import { formatDriverDate } from "./formatDriverDate";

export interface DriverDetails {
  id?: string;
  nome?: string;
  cpf?: string;
  sexo?: string;
  categoria?: string;
  uf_emissao?: string;
  data_validade?: string;
  data_emissao?: string;
  permissionario?: unknown;
  quadro_observacoes_cnh?: unknown;
  observacoes?: unknown;
  cursos_especializados?: unknown;
  codigo_seguranca?: string;
  numero_seguranca_cnh?: string;
  [key: string]: unknown;
}

export interface SpecializedCourse {
  code: string;
  title: string;
  /** Only the course's own supplied date, never the licence expiration. */
  validity: string | null;
}

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
export const courseCatalog = [
  { code: "CETPP", names: ["CETPP", "MOPP", "TRANSPORTE DE PRODUTOS PERIGOSOS"], title: "Curso Especializado de Transporte de Produtos Perigosos (CETPP)" },
  { code: "CETCP", names: ["CETCP", "TRANSPORTE COLETIVO DE PASSAGEIROS"], title: "Curso Especializado de Transporte Coletivo de Passageiros (CETCP)" },
  { code: "CETVE", names: ["CETVE", "TRANSPORTE DE VEICULOS DE EMERGENCIA"], title: "Curso Especializado de Transporte de Veículos de Emergência (CETVE)" },
  { code: "CETCI", names: ["CETCI", "TRANSPORTE DE CARGA INDIVISIVEL"], title: "Curso Especializado de Transporte de Carga Indivisível (CETCI)" },
  { code: "CETE", names: ["CETE", "TRANSPORTE ESCOLAR"], title: "Curso Especializado de Transporte Escolar (CETE)" },
] as const;
const catalog = courseCatalog;

export function isProvisionalLicense(user: DriverDetails): boolean {
  const value = user.permissionario;
  if (value === true || value === 1) return true;
  if (typeof value !== "string") return false;
  return ["SIM", "S", "TRUE", "1", "P", "PPD", "PERMISSIONARIO", "PERMISSAO PARA DIRIGIR", "PROVISORIA"].includes(normalize(value.trim()));
}

export function getSpecializedCourses(user: DriverDetails): SpecializedCourse[] {
  const found = new Map<string, SpecializedCourse>();
  const validDate = (value: unknown): string | null =>
    typeof value === "string" && formatDriverDate(value) !== "—" ? formatDriverDate(value) : null;
  const remember = (entry: typeof catalog[number], validity: string | null) => {
    const previous = found.get(entry.code);
    found.set(entry.code, { code: entry.code, title: entry.title, validity: validity ?? previous?.validity ?? null });
  };

  // Legacy records keep course codes in the CNH observations. EAR and
  // restrictions such as A/B are not course registrations.
  for (const raw of Array.isArray(user.cursos_especializados) ? [] : [user.quadro_observacoes_cnh, user.observacoes]) {
    if (typeof raw !== "string") continue;
    const text = normalize(raw);
    const hits: { entry: typeof catalog[number]; start: number; end: number }[] = [];
    for (const entry of catalog) {
      const pattern = new RegExp(`\\b(?:${entry.names.join("|")})\\b`, "g");
      for (const match of text.matchAll(pattern)) {
        const before = text.slice(Math.max(0, match.index! - 20), match.index!);
        // Do not turn explicit absence into a qualification.
        if (/\b(?:SEM|NAO POSSUI|NAO REALIZOU|NAO TEM)\s*(?:CURSO\s*(?:DE\s*)?)?$/.test(before)) continue;
        hits.push({ entry, start: match.index!, end: match.index! + match[0].length });
      }
    }
    hits.sort((a, b) => a.start - b.start);
    hits.forEach((hit, i) => {
      const trailing = text.slice(hit.end, hits[i + 1]?.start ?? text.length);
      // Only explicitly labelled validity can be attached to a course.
      // An unlabelled date might be completion/issuance, not expiration.
      const date = trailing.match(/^[\s:;,()\-–—]*(?:VALIDO(?:\s+ATE)?|VALIDADE(?:\s+ATE)?|VENCIMENTO)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\b/);
      remember(hit.entry, validDate(date?.[1]));
    });
  }
  // Structured data, when provided, takes precedence over legacy observations.
  if (Array.isArray(user.cursos_especializados)) {
    for (const raw of user.cursos_especializados) {
      if (!raw || typeof raw !== "object") continue;
      const record = raw as Record<string, unknown>;
      const code = typeof record.codigo === "string" ? record.codigo : record.code;
      const entry = typeof code === "string" ? catalog.find(item => item.names.some(name => name === normalize(code.trim()))) : undefined;
      if (entry) remember(entry, validDate(record.validade ?? record.data_validade ?? record.validity));
    }
  }
  return catalog.flatMap(entry => found.has(entry.code) ? [found.get(entry.code)!] : []);
}
