/**
 * Domain fallback system
 * -----------------------
 * Mantém uma lista de dominios VISIVEIS (reservas) e um PRIMARIO oculto.
 * Regra:
 *   - O usuario SEMPRE deve ver um dominio VISIVEL na URL.
 *   - O primario (.com) NUNCA é redirecionado para, exceto se TODOS os
 *     visiveis estiverem fora do ar (ultimo recurso).
 *   - O dominio atual é testado primeiro; se vivo, mantem.
 *   - Se cair, procura outro visivel vivo em paralelo.
 *   - So se nenhum visivel responder, tenta o primario.
 *
 * Tambem tenta puxar uma lista remota atualizada (Supabase Storage publico)
 * para permitir adicionar novos dominios sem precisar de rebuild/APK novo.
 */

// === DOMINIOS VISIVEIS (reservas) — esses aparecem para o usuario ===
const BUILTIN_VISIBLE = [
  "documento-digitalbr.online",
];

// === DOMINIO PRIMARIO — so usado quando TODOS os visiveis cairem ===
// Deixe null ate comprar o .com; quando comprar, coloque aqui.
const BUILTIN_PRIMARY: string | null = "meudocdigital.com";

// URL do JSON remoto com a lista atualizada (Supabase Storage publico).
// Formato esperado:
//   {"visible":["a.online","b.site"],"primary":"documanager.com"}
const REMOTE_LIST_URL =
  "https://tafqrdyqllaamzoebsqc.supabase.co/storage/v1/object/public/cnh-images/config/domains.json";

const STORAGE_KEY = "cnh_active_domain";
const STORAGE_KEY_LIST = "cnh_domain_list";
const STORAGE_KEY_TS = "cnh_domain_list_ts";
const REMOTE_TTL_MS = 30 * 60 * 1000; // 30 min

async function probe(domain: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`https://${domain}/health.json?t=${Date.now()}`, {
      method: "GET",
      cache: "no-store",
      signal: ctrl.signal,
      mode: "cors",
    });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

async function fetchRemoteConfig(): Promise<{
  visible: string[];
  primary: string | null;
}> {
  try {
    const cachedTs = Number(localStorage.getItem(STORAGE_KEY_TS) || 0);
    const cached = localStorage.getItem(STORAGE_KEY_LIST);
    if (cached && Date.now() - cachedTs < REMOTE_TTL_MS) {
      return JSON.parse(cached);
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(`${REMOTE_LIST_URL}?t=${Date.now()}`, {
      cache: "no-store",
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) {
      return cached ? JSON.parse(cached) : { visible: [], primary: null };
    }
    const data = await res.json();
    const cfg = {
      visible: Array.isArray(data?.visible) ? data.visible : Array.isArray(data?.domains) ? data.domains : [],
      primary: typeof data?.primary === "string" ? data.primary : null,
    };
    if (cfg.visible.length || cfg.primary) {
      localStorage.setItem(STORAGE_KEY_LIST, JSON.stringify(cfg));
      localStorage.setItem(STORAGE_KEY_TS, String(Date.now()));
    }
    return cfg;
  } catch {
    const cached = localStorage.getItem(STORAGE_KEY_LIST);
    return cached ? JSON.parse(cached) : { visible: [], primary: null };
  }
}

function isLovableHost(host: string): boolean {
  return (
    host.endsWith(".lovable.app") ||
    host.endsWith(".lovableproject.com") ||
    host.endsWith(".lovable.dev") ||
    host.endsWith(".replit.dev") ||
    host.endsWith(".repl.co") ||
    host.endsWith(".replit.app") ||
    host === "localhost" ||
    host.startsWith("127.")
  );
}

async function findFirstAlive(domains: string[], timeoutMs = 3500): Promise<string | null> {
  if (domains.length === 0) return null;
  return new Promise((resolve) => {
    let resolved = false;
    let pending = domains.length;
    domains.forEach(async (d) => {
      const ok = await probe(d, timeoutMs);
      pending--;
      if (ok && !resolved) {
        resolved = true;
        resolve(d);
      } else if (pending === 0 && !resolved) {
        resolve(null);
      }
    });
  });
}

/**
 * Roda na inicializacao.
 * Garante que o usuario so veja dominios VISIVEIS, a menos que todos tenham caido.
 */
export async function ensureLiveDomain(): Promise<void> {
  if (typeof window === "undefined") return;
  const currentHost = window.location.hostname.replace(/^www\./, "");

  // Preview do Lovable, localhost, ou APK (capacitor:// / file://) — sai.
  const proto = window.location.protocol;
  if (proto !== "https:" && proto !== "http:") return;
  if (isLovableHost(currentHost)) return;

  // Carrega lista remota + embutida.
  const remote = await fetchRemoteConfig();
  const visible = Array.from(new Set([...remote.visible, ...BUILTIN_VISIBLE]));
  const primary = remote.primary || BUILTIN_PRIMARY;

  const path = window.location.pathname + window.location.search + window.location.hash;

  // --- Caso 1: usuario ja esta num dominio VISIVEL ---
  if (visible.includes(currentHost)) {
    const aliveHere = await probe(currentHost, 3500);
    if (aliveHere) {
      localStorage.setItem(STORAGE_KEY, currentHost);
      return;
    }
    // Caiu: procura outro visivel.
    const winner = await findFirstAlive(visible.filter((d) => d !== currentHost), 3500);
    if (winner) {
      localStorage.setItem(STORAGE_KEY, winner);
      window.location.replace(`https://${winner}${path}`);
      return;
    }
    // Nenhum visivel vivo: sobe o primario como ultimo recurso.
    if (primary && primary !== currentHost) {
      const primaryAlive = await probe(primary, 3500);
      if (primaryAlive) {
        localStorage.setItem(STORAGE_KEY, primary);
        window.location.replace(`https://${primary}${path}`);
      }
    }
    return;
  }

  // --- Caso 2: usuario esta no primario (ou em outro dominio fora da lista) ---
  // Se o primario estiver vivo, mas nao queremos que ele fique visivel,
  // tentamos redirecionar para o primeiro visivel disponivel.
  if (currentHost === primary || !visible.includes(currentHost)) {
    const visibleWinner = await findFirstAlive(visible, 3500);
    if (visibleWinner) {
      localStorage.setItem(STORAGE_KEY, visibleWinner);
      window.location.replace(`https://${visibleWinner}${path}`);
      return;
    }
    // Se so o primario estiver vivo, mantem nele (ultimo recurso).
    if (primary && currentHost === primary) {
      const alive = await probe(primary, 3500);
      if (alive) {
        localStorage.setItem(STORAGE_KEY, primary);
        return;
      }
    }
  }
}
