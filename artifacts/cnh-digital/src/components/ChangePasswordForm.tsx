import { useState, type FormEvent } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export default function ChangePasswordForm({ userId }: { userId?: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    if (!userId) { setError("Entre novamente na sua conta para alterar a senha."); return; }
    if (next !== confirmation) { setError("A confirmação não corresponde à nova senha."); return; }
    if (next === current) { setError("A nova senha deve ser diferente da senha atual."); return; }
    if (next.length < 8 || next.length > 64 || new TextEncoder().encode(next).length > 72 || !next.trim()) {
      setError("Use de 8 a 64 caracteres, até 72 bytes."); return;
    }
    setBusy(true);
    try {
      const { data, error: requestError } = await supabase.functions.invoke("user-change-password", {
        body: { user_id: userId, current_password: current, new_password: next },
      });
      if (requestError || !data?.success) {
        setError(data?.error || "Não foi possível alterar a senha. Verifique a conexão e se o servidor está atualizado.");
        return;
      }
      setCurrent("");
      setNext("");
      setConfirmation("");
      setVisible(false);
      setSuccess("Senha alterada. Use a nova senha nos próximos acessos. Sua CNH foi preservada.");
      // Do not replace the stored driver, document images or legacy session.
    } catch {
      setError("Não foi possível confirmar a alteração. Confira sua conexão antes de tentar novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6 rounded-2xl bg-white p-5 shadow-sm" aria-labelledby="password-title">
      <h3 id="password-title" className="mb-2 flex items-center gap-2 text-[17px] font-bold text-[#0C1B3A]">
        <KeyRound size={21} /> Alterar senha
      </h3>
      <p className="mb-4 text-sm text-[#666]">
        Confirme sua senha atual. A senha antiga deixará de funcionar nos próximos acessos; seus documentos serão mantidos.
      </p>
      <form onSubmit={submit} className="space-y-3">
        {([
          ["Senha atual", "current-password", current, setCurrent],
          ["Nova senha", "new-password", next, setNext],
          ["Confirmar nova senha", "new-password", confirmation, setConfirmation],
        ] as const).map(([label, autoComplete, value, setter], index) => (
          <label key={label} className="block text-sm font-semibold text-[#222]">
            {label}
            <input
              type={visible ? "text" : "password"}
              autoComplete={autoComplete}
              value={value}
              onChange={e => { setter(e.target.value); setSuccess(""); setError(""); }}
              required
              minLength={index === 0 ? 1 : 8}
              maxLength={index === 0 ? 1024 : 64}
              disabled={busy}
              className="mt-1 block w-full rounded-lg border border-[#b8bdc5] bg-white px-3 py-3 font-normal outline-none focus:ring-2 focus:ring-[#1A56DB]"
            />
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm text-[#555]">
          <input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />
          Mostrar senhas
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {success && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{success}</p>}
        <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1859a5] px-4 py-3 font-bold text-white disabled:opacity-60">
          {busy && <Loader2 size={18} className="animate-spin" />}
          {busy ? "Salvando…" : "Salvar nova senha"}
        </button>
      </form>
    </section>
  );
}
