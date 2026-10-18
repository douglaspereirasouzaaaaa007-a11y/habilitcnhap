import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import SplashScreen from "@/components/SplashScreen";
import LoginPage from "./LoginPage";
import LockScreen from "./LockScreen";
import { clearCnhSession, readStoredCnhUser } from "@/lib/cnhUserPersistence";

const ONE_HOUR = 60 * 60 * 1000;

/**
 * Rota "/" — mostra splash (4s) e decide o proximo passo:
 *  - Sem usuario salvo -> LoginPage
 *  - Usuario salvo + sessao ativa (<1h) -> /home direto
 *  - Usuario salvo + sessao >1h -> LockScreen (chave de acesso)
 */
const BootstrapPage = () => {
  const navigate = useNavigate();
  const [showSplash, setShowSplash] = useState(true);
  const [mode, setMode] = useState<"login" | "lock" | null>(null);

  useEffect(() => {
    if (showSplash) return;
    const storedUser = readStoredCnhUser();
    const lastActive = Number(localStorage.getItem("cnh_last_active") || 0);
    const token = localStorage.getItem("cnh_token");

    if (storedUser && token && lastActive && Date.now() - lastActive < ONE_HOUR) {
      localStorage.setItem("cnh_last_active", String(Date.now()));
      navigate("/home", { replace: true });
      return;
    }
    if (storedUser) {
      setMode("lock");
      return;
    }
    if (token) clearCnhSession();
    setMode("login");
  }, [showSplash, navigate]);

  if (showSplash) return <SplashScreen onFinish={() => setShowSplash(false)} />;
  if (mode === "lock") return <LockScreen />;
  if (mode === "login") return <LoginPage />;
  return null;
};

export default BootstrapPage;
