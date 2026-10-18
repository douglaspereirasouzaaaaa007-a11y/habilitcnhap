import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle } from "lucide-react";

const HIDDEN_ROUTES = ["/", "/login", "/govbr-login", "/lock"];

const isDemoUser = (): boolean => {
  try {
    const u = JSON.parse(localStorage.getItem("cnh_user") || "{}");
    const cpf = (u?.cpf || u?.username || "").toString().replace(/\D/g, "");
    return cpf === "12345678910";
  } catch {
    return false;
  }
};

const DemoBanner = () => {
  const location = useLocation();
  const [demo, setDemo] = useState<boolean>(isDemoUser);

  useEffect(() => {
    setDemo(isDemoUser());
    const onStorage = () => setDemo(isDemoUser());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [location.pathname]);

  if (!demo) return null;
  if (HIDDEN_ROUTES.includes(location.pathname)) return null;
  if (location.pathname.startsWith("/admin-secreto")) return null;

  return (
    <div
      className="fixed left-0 right-0 z-[9999] flex items-center justify-center gap-2 px-3 py-1.5 text-[11px] font-bold text-black shadow-md animate-pulse"
      style={{
        top: "calc(env(safe-area-inset-top, 0px))",
        backgroundColor: "#FFD500",
        letterSpacing: "0.4px",
      }}
      role="status"
    >
      <AlertTriangle size={14} strokeWidth={2.5} />
      <span>MODO DEMONSTRAÇÃO — CNH FICTÍCIA APENAS PARA TESTES</span>
    </div>
  );
};

export default DemoBanner;
