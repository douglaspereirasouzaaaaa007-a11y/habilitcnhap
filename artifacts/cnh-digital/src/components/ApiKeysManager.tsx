import { useEffect, useState } from "react";
import { toast } from "sonner";

type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};
type Props = {
  adminCall: (action: string, extra?: Record<string, any>) => Promise<any>;
};

export function ApiKeysManager({ adminCall }: Props) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [name, setName] = useState("");
  const [newKey, setNewKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const data = await adminCall("list_api_keys");
      setKeys(data.api_keys);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar as chaves.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [adminCall]);

  async function generate() {
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      const data = await adminCall("create_api_key", { name: name.trim() });
      setNewKey(data.key);
      setKeys(current => [data.api_key, ...current]);
      setName("");
      toast.success("API key gerada. Copie e guarde em local seguro.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao gerar chave.");
    } finally {
      setBusy(false);
    }
  }
  async function revoke(key: ApiKey) {
    if (!window.confirm(`Revogar a chave "${key.name}"? A integração que usa essa chave deixará de funcionar imediatamente.`)) return;
    setBusy(true);
    try {
      const data = await adminCall("revoke_api_key", { key_id: key.id });
      setKeys(current => current.map(item => item.id === key.id ? data.api_key : item));
      if (newKey.startsWith(key.prefix)) setNewKey("");
      toast.success("Chave revogada.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao revogar chave.");
    } finally { setBusy(false); }
  }

  return <section className="border border-border rounded-xl p-4 space-y-3">
    <h3 className="text-sm font-bold">Chaves de API</h3>
    <p className="text-xs text-muted-foreground">Gere uma chave por integração. Use o header <code>x-api-key</code>. A chave completa aparece somente ao gerar; depois, apenas o prefixo fica visível.</p>
    <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void generate(); }}>
      <label className="sr-only" htmlFor="api-key-name">Nome da integração</label>
      <input id="api-key-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Nome da integração" required className="min-w-0 flex-1 bg-muted rounded-lg px-3 py-2 text-sm" />
      <button disabled={busy || !name.trim()} className="bg-primary text-primary-foreground rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{busy ? "Aguarde..." : "Gerar API key"}</button>
    </form>
    {newKey && <div className="border border-amber-500/40 bg-amber-500/5 rounded-lg p-3 space-y-2" role="status">
      <p className="text-xs font-semibold">Copie agora. Não será possível consultar esta chave novamente.</p>
      <code className="block break-all select-all text-xs">{newKey}</code>
      <div className="flex gap-3">
        <button type="button" className="text-sm underline" onClick={async () => {
          try { await navigator.clipboard.writeText(newKey); toast.success("Chave copiada."); }
          catch { toast.error("Não foi possível copiar. Selecione a chave e copie manualmente."); }
        }}>Copiar chave</button>
        <button type="button" className="text-sm underline" onClick={() => setNewKey("")}>Ocultar chave</button>
      </div>
    </div>}
    {loading && <p className="text-xs" role="status">Carregando chaves...</p>}
    {error && <div role="alert" className="text-sm text-destructive">{error} <button className="underline" onClick={() => void load()}>Tentar novamente</button></div>}
    {!loading && !error && keys.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma chave gerada. Crie sua primeira API key acima.</p>}
    <ul className="space-y-2">
      {keys.map(key => <li key={key.id} className="border border-border rounded-lg p-3 flex flex-wrap justify-between items-center gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold break-all">{key.name} <span className="text-xs text-muted-foreground">— {key.revoked_at ? "Revogada" : "Ativa"}</span></p>
          <code className="text-xs">{key.prefix}…</code>
          <p className="text-[11px] text-muted-foreground">Criada: {new Date(key.created_at).toLocaleString("pt-BR")} · Último uso: {key.last_used_at ? new Date(key.last_used_at).toLocaleString("pt-BR") : "Nunca"}</p>
        </div>
        {!key.revoked_at && <button disabled={busy} onClick={() => void revoke(key)} className="text-destructive text-sm underline disabled:opacity-50">Revogar</button>}
      </li>)}
    </ul>
  </section>;
}
