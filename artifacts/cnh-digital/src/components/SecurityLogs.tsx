import { useEffect, useState } from "react";

type Entry = {
  id: string;
  created_at: string;
  metadata: {
    request_id: string; method: string; route: string; action: string | null;
    peer_ip: string; reported_ip: string; forwarded_for: string; origin: string;
    referer: string; user_agent: string; actor: string; key_id: string | null;
    status: number; outcome: string; duration_ms: number;
  };
};

export function SecurityLogs({ load }: {
  load: (action: string, extra?: Record<string, unknown>) => Promise<{ logs: Entry[]; next_before: string | null }>;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fetchEntries = async (older = false) => {
    setLoading(true);
    setError("");
    try {
      const result = await load("security_logs", older && cursor ? { before: cursor } : {});
      setEntries(prev => older ? [...prev, ...result.logs] : result.logs);
      setCursor(result.logs.length === 100 ? result.next_before : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar a auditoria");
    } finally { setLoading(false); }
  };
  useEffect(() => { void fetchEntries(); }, []);

  return (
    <section className="bg-card rounded-2xl p-5 shadow-lg space-y-4">
      <h2 className="font-bold">Auditoria de segurança</h2>
      <p className="text-xs text-muted-foreground">
        Requisições recebidas após esta atualização, com retenção de 90 dias.
        IP informado pelo proxy, origem e referência são metadados: podem ser forjados
        e não indicam endereço físico. Chaves aparecem apenas como identificadores, nunca como tokens.
      </p>
      <button className="gov-btn px-4 py-2 text-sm disabled:opacity-50" disabled={loading} onClick={() => void fetchEntries()}>
        {loading ? "Carregando..." : "Atualizar registros"}
      </button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!loading && !entries.length && !error && <p className="text-sm">Nenhum registro disponível.</p>}
      <div className="space-y-3">
        {entries.map(({ id, created_at, metadata: m }) => (
          <details key={id} className="border border-border rounded-lg p-3 text-xs">
            <summary className="cursor-pointer break-words">
              <span className={m.status >= 400 || m.outcome === "failed" ? "text-destructive" : "text-foreground"}>
                {m.status} · {m.method} · {m.action || m.route}
              </span>
              <span className="block text-muted-foreground mt-1">
                {new Date(created_at).toLocaleString("pt-BR")} · IP informado: {m.reported_ip || "não disponível"}
              </span>
            </summary>
            <dl className="mt-3 space-y-2 break-all">
              {[
                ["Rota", m.route], ["Ação", m.action], ["Resultado", m.outcome],
                ["Ator autenticado", m.actor], ["Identificador da chave/sessão", m.key_id],
                ["IP da conexão", m.peer_ip], ["Cadeia informada pelo proxy", m.forwarded_for],
                ["Origem declarada", m.origin], ["Página de referência", m.referer],
                ["Navegador / cliente", m.user_agent], ["ID da requisição", m.request_id],
                ["Duração", `${m.duration_ms} ms`],
              ].map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value || "Não informado"}</dd></div>)}
            </dl>
          </details>
        ))}
      </div>
      {cursor && <button disabled={loading} className="text-sm underline disabled:opacity-50" onClick={() => void fetchEntries(true)}>Carregar registros anteriores</button>}
    </section>
  );
}
