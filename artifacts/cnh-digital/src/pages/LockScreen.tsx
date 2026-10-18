import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { clearCnhSession, persistCnhUser, readStoredCnhUser } from "@/lib/cnhUserPersistence";

/**
 * Tela de senha — usuario ja logado antes,
 * volta apos > 1h e precisa reinserir a senha.
 */
const LockScreen = () => {
  const navigate = useNavigate();
  const storedUser = readStoredCnhUser();
  const cpf: string = storedUser?.cpf || "";
  const username: string = storedUser?.username || "";
  const userId: string = storedUser?.id || "";
  const nome = String(storedUser?.nome || "");
  const firstName = nome?.split(" ")[0] || "";

  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setLoading(true);
    setError("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("user-login", {
        body: { cpf: cpf || username, user_id: userId || undefined, password },
      });
      if (fnError || !data?.success) {
        setError(data?.error || "Senha incorreta");
        setLoading(false);
        return;
      }
      await persistCnhUser({ ...storedUser, ...data.user });
      localStorage.setItem("cnh_token", "authenticated");
      localStorage.setItem("cnh_last_active", String(Date.now()));
      navigate("/home", { replace: true });
    } catch {
      setError("Erro de conexão");
      setLoading(false);
    }
  };

  const handleForgot = () => {
    clearCnhSession();
    navigate("/govbr-login", { replace: true });
  };

  return (
    <div
      style={{
        fontFamily: "'Open Sans', sans-serif",
        minHeight: "100dvh",
        backgroundColor: "#F3F3F3",
        paddingTop: "env(safe-area-inset-top, 0px)",
      }}
    >
      {/* Header azul escuro */}
      <header
        style={{
          background: "#0B1E3F",
          color: "#fff",
          padding: "18px 20px",
          fontWeight: 700,
          fontSize: 15,
          letterSpacing: 0.5,
        }}
      >
        INSERIR SENHA
      </header>

      <div style={{ padding: 16 }}>
        <div
          style={{
            background: "#fff",
            borderRadius: 8,
            padding: "22px 20px",
            boxShadow: "0 2px 6px rgba(0,0,0,0.05)",
            animation: "fade-in 0.4s ease-out",
          }}
        >
          <h1 style={{ fontSize: 17, fontWeight: 700, color: "#222", margin: 0 }}>
            Digite a sua senha
          </h1>
          {firstName && (
            <p style={{ fontSize: 13, color: "#555", margin: "6px 0 0" }}>
              Bem-vindo(a) de volta, <strong>{firstName}</strong>
            </p>
          )}

          <div style={{ borderTop: "1px solid #E5E5E5", margin: "14px 0 18px" }} />

          <form onSubmit={handleSubmit}>
            <input
              type="text"
              name="username"
              value={cpf || username}
              readOnly
              autoComplete="username"
              tabIndex={-1}
              aria-hidden="true"
              style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
            />
            <label style={{ fontSize: 13, fontWeight: 700, color: "#222", marginBottom: 6, display: "block" }}>
              Senha
            </label>

            <div style={{ position: "relative", marginBottom: 6 }}>
              <input
                type={show ? "text" : "password"}
                name="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="current-password"
                style={{
                  width: "100%",
                  border: "1.5px solid #1351B4",
                  borderRadius: 6,
                  padding: "14px 44px 14px 14px",
                  fontSize: 15,
                  outline: "none",
                  boxSizing: "border-box",
                  background: "#fff",
                }}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                style={{
                  position: "absolute",
                  right: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#666",
                  padding: 4,
                }}
                aria-label="Mostrar senha"
              >
                {show ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>

            {error && (
              <div
                style={{
                  background: "#FEE2E2",
                  color: "#991B1B",
                  fontSize: 12,
                  padding: "8px 12px",
                  borderRadius: 6,
                  margin: "10px 0",
                  textAlign: "center",
                  fontWeight: 600,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !password}
              style={{
                marginTop: 16,
                width: "100%",
                padding: "13px",
                borderRadius: 9999,
                backgroundColor: "#1351B4",
                color: "#fff",
                fontWeight: 700,
                fontSize: 15,
                border: "none",
                cursor: "pointer",
                opacity: loading || !password ? 0.6 : 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              {loading ? (
                <span
                  style={{
                    width: 18,
                    height: 18,
                    border: "2px solid #fff",
                    borderTopColor: "transparent",
                    borderRadius: "50%",
                    display: "inline-block",
                    animation: "spin 1s linear infinite",
                  }}
                />
              ) : (
                "ENTRAR"
              )}
            </button>

            <button
              type="button"
              onClick={handleForgot}
              style={{
                marginTop: 18,
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                background: "none",
                border: "none",
                color: "#1351B4",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <KeyRound size={16} />
              ESQUECI A SENHA
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default LockScreen;
