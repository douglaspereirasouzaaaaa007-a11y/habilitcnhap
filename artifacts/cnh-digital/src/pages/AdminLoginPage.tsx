import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Lock, Shield, KeyRound } from "lucide-react";

const AdminLoginPage = () => {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState<"login" | "pin" | "create_pin">("login");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const { data, error: fnError } = await supabase.functions.invoke("admin-login", {
        body: { username, password },
      });

      if (fnError) {
        setError("Sistema temporariamente instável. Aguarde alguns segundos e tente novamente.");
        return;
      }

      if (!data?.success) {
        setError(data?.error || "Credenciais inválidas");
        return;
      }

      // Guarda credenciais e token de sessão
      sessionStorage.setItem("admin_username", username);
      sessionStorage.removeItem("admin_password");
      if (data?.token) sessionStorage.setItem("admin_token", data.token);

      if (data?.has_pin) {
        setStep("pin");
      } else {
        setStep("create_pin");
      }
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(false);
    }
  };

  const handlePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 4) { setError("PIN deve ter pelo menos 4 dígitos"); return; }
    setLoading(true);
    setError("");

    try {
      const { data, error: fnError } = await supabase.functions.invoke("admin-login", {
        body: { username, pin, verify_pin: true },
      });

      if (fnError || !data?.success) {
        setError("PIN incorreto");
        setPin("");
        return;
      }

      // Guarda token retornado pelo PIN — substitui bcrypt nas chamadas do dashboard
      if (data?.token) sessionStorage.setItem("admin_token", data.token);
      setPassword("");
      navigate("/admin-secreto-cnh-m3tr4lh4/dashboard");
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(false);
    }
  };

  const handleCreatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.length < 4) { setError("PIN deve ter pelo menos 4 dígitos"); return; }
    if (newPin !== confirmPin) { setError("PINs não coincidem"); return; }
    setLoading(true);
    setError("");

    try {
      const { data, error: fnError } = await supabase.functions.invoke("admin-login", {
        body: { username, password, set_pin: true, new_pin: newPin },
      });

      if (fnError || !data?.success) {
        setError(data?.error || "Erro ao criar PIN");
        return;
      }

      if (data?.token) sessionStorage.setItem("admin_token", data.token);
      navigate("/admin-secreto-cnh-m3tr4lh4/dashboard");
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[hsl(220,30%,10%)] flex items-center justify-center p-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="flex flex-col items-center mb-8">
          <div className="bg-primary/20 p-4 rounded-full mb-4">
            {step === "login" ? <Shield size={40} className="text-primary" /> : <KeyRound size={40} className="text-primary" />}
          </div>
          <h1 className="text-2xl font-bold text-primary-foreground tracking-wider">
            {step === "login" ? "PAINEL ADMIN" : step === "pin" ? "DIGITE SEU PIN" : "CRIE SEU PIN"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {step === "login" ? "Gerenciamento de CNH Digital" : step === "pin" ? "Segurança adicional" : "PIN de 4-6 dígitos para acesso rápido"}
          </p>
        </div>

        {step === "login" && (
          <form onSubmit={handleLogin} className="bg-card rounded-2xl p-6 shadow-xl space-y-4 animate-scale-in">
            {error && (
              <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-lg text-center font-medium">
                {error}
              </div>
            )}

            <div>
              <label className="text-xs text-muted-foreground font-semibold mb-1 block">Usuário</label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full bg-muted rounded-lg pl-10 pr-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                  placeholder="admin"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground font-semibold mb-1 block">Senha</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-muted rounded-lg px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                placeholder="••••••••"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <span className="animate-spin h-5 w-5 border-2 border-card border-t-transparent rounded-full" />
              ) : (
                "ENTRAR"
              )}
            </button>
          </form>
        )}

        {step === "pin" && (
          <form onSubmit={handlePinLogin} className="bg-card rounded-2xl p-6 shadow-xl space-y-4 animate-scale-in">
            {error && (
              <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-lg text-center font-medium">
                {error}
              </div>
            )}

            <div>
              <label className="text-xs text-muted-foreground font-semibold mb-1 block">PIN de Acesso</label>
              <input
                type="tel"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full bg-muted rounded-lg px-4 py-4 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary"
                placeholder="••••"
                autoFocus
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading || pin.length < 4}
              className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <span className="animate-spin h-5 w-5 border-2 border-card border-t-transparent rounded-full" />
              ) : (
                "VERIFICAR PIN"
              )}
            </button>

            <button
              type="button"
              onClick={() => { setStep("login"); setPin(""); setError(""); }}
              className="w-full text-sm text-muted-foreground hover:text-primary transition-colors"
            >
              Voltar ao login
            </button>
          </form>
        )}

        {step === "create_pin" && (
          <form onSubmit={handleCreatePin} className="bg-card rounded-2xl p-6 shadow-xl space-y-4 animate-scale-in">
            {error && (
              <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-lg text-center font-medium">
                {error}
              </div>
            )}

            <div>
              <label className="text-xs text-muted-foreground font-semibold mb-1 block">Novo PIN (4-6 dígitos)</label>
              <input
                type="tel"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full bg-muted rounded-lg px-4 py-4 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary"
                placeholder="••••"
                autoFocus
                required
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground font-semibold mb-1 block">Confirmar PIN</label>
              <input
                type="tel"
                inputMode="numeric"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full bg-muted rounded-lg px-4 py-4 text-center text-2xl font-bold tracking-[0.5em] outline-none focus:ring-2 focus:ring-primary"
                placeholder="••••"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading || newPin.length < 4}
              className="gov-btn w-full flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <span className="animate-spin h-5 w-5 border-2 border-card border-t-transparent rounded-full" />
              ) : (
                "CRIAR PIN E ENTRAR"
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AdminLoginPage;
