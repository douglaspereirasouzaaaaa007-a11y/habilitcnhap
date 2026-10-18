import { useEffect, useRef, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

type Status = { total: number; candidates: number; running: boolean };
type Props = {
  load: (action: string, extra?: Record<string, unknown>) => Promise<any>;
  onChanged: () => Promise<void>;
};

export function AbuseCleanup({ load, onChanged }: Props) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const callbacks = useRef({ load, onChanged });
  useEffect(() => { callbacks.current = { load, onChanged }; }, [load, onChanged]);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let previous: number | undefined;
    const poll = async () => {
      try {
        const next: Status = await callbacks.current.load("abuse_cleanup_status");
        if (cancelled) return;
        setStatus(next);
        setError("");
        if (previous !== undefined && previous !== next.candidates) await callbacks.current.onChanged();
        previous = next.candidates;
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Falha ao consultar a limpeza.");
      } finally {
        if (!cancelled) timer = setTimeout(poll, 10000);
      }
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [refresh]);

  const start = async () => {
    if (!status || starting || status.running) return;
    const approved = window.confirm(
      `Excluir até ${status.candidates.toLocaleString("pt-BR")} cadastros “LULA É 22” sem documentos?\n\n` +
      "Somente esse grupo será analisado. Registros com PDF, imagem, foto, QR, veículos ou arquivo local serão preservados. " +
      "Cada lote terá backup privado conferido antes da exclusão. Esta ação remove os cadastros da lista e seus logins.");
    if (!approved) return;
    setStarting(true);
    try {
      await load("abuse_cleanup_start", { confirm: "EXCLUIR SOMENTE LULA É 22 SEM DOCUMENTOS" });
      toast.success("Limpeza iniciada. Cada lote só será excluído após a conferência do backup.");
      setRefresh(value => value + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível iniciar a limpeza.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <section className="mb-4 rounded-lg border border-border bg-muted/30 p-3 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        <ShieldCheck size={17} /> Limpeza de cadastros abusivos
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Apenas “LULA É 22” sem documentos. CNHs com PDF, imagens ou outros documentos são preservadas.
        Backup privado obrigatório antes de cada exclusão.
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-destructive">{error}</p>
      ) : status ? (
        <>
          <p className="mt-2">
            {status.candidates.toLocaleString("pt-BR")} registro(s) sem documentos no critério.
            {status.running ? " Limpeza em andamento." : ""}
          </p>
          {status.candidates > 0 && !status.running && (
            <button onClick={start} disabled={starting}
              className="mt-2 rounded-lg bg-destructive px-3 py-2 text-xs font-semibold text-destructive-foreground disabled:opacity-50">
              {starting ? "INICIANDO..." : "LIMPAR SOMENTE OS CADASTROS ABUSIVOS"}
            </button>
          )}
          {status.running && <p className="mt-2 flex items-center gap-2 text-xs"><Loader2 size={14} className="animate-spin" /> Acompanhamento atualizado a cada 10 segundos.</p>}
          {!status.running && status.candidates > 0 && <p className="mt-1 text-xs text-muted-foreground">Arquivos locais também são verificados: registros com arquivos não serão excluídos. Falhas interrompem a limpeza e ficam nos logs.</p>}
          {status.candidates === 0 && <p className="mt-1 text-xs text-green-700">Nenhum cadastro abusivo sem documentos no critério.</p>}
        </>
      ) : <p className="mt-2 text-xs">Conferindo cadastros…</p>}
    </section>
  );
}
