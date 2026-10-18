import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { Menu, Bell } from "lucide-react";
import cardCondutor from "@/assets/card-condutor.png";
import cardVeiculos from "@/assets/card-veiculos.png";
import cardInfracoes from "@/assets/card-infracoes.png";
import cardEducacao from "@/assets/card-educacao.png";
import footerLogos from "@/assets/footer-logos.png";
import AppDrawer from "@/components/AppDrawer";
import { clearCnhSession, readStoredCnhUser } from "@/lib/cnhUserPersistence";

// Preload all images immediately on module load
const preloadImg = (src: string) => { const img = new Image(); img.src = src; };
[cardCondutor, cardVeiculos, cardInfracoes, cardEducacao, footerLogos].forEach(preloadImg);

interface UserData {
  nome: string;
  cpf: string;
}

const HomePage = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserData | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("cnh_token");
    const storedUser = readStoredCnhUser<UserData & Record<string, unknown>>();
    if (!token || !storedUser) {
      clearCnhSession();
      navigate("/", { replace: true });
      return;
    }
    localStorage.setItem("cnh_last_active", String(Date.now()));
    setUser(storedUser);
    setAvatar(localStorage.getItem("cnh_avatar"));
  }, [navigate]);

  if (!user) return null;

  const firstName = user.nome?.split(" ")[0] || "Usuário";
  const firstLetter = firstName.charAt(0).toUpperCase();

  return (
    <div className="min-h-[100dvh] flex flex-col page-enter" style={{ backgroundColor: "#EAECF0" }}>
      {/* Dark blue header with rounded bottom corners */}
      <header
        className="flex items-center justify-between px-4 py-4 pb-6"
        style={{
          backgroundColor: "#0C1B3A",
          borderBottomLeftRadius: "24px",
          borderBottomRightRadius: "24px",
          paddingTop: "calc(env(safe-area-inset-top, 28px) + 8px)",
        }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => setDrawerOpen(true)}
            className="p-1 active:scale-90 transition-transform"
            aria-label="Abrir menu"
          >
            <Menu size={24} color="#fff" />
          </button>
          <span className="text-white text-lg" style={{ fontWeight: 700, letterSpacing: "0.5px" }}>{firstName.toUpperCase()}</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/central-mensagens")}
            className="relative p-1 active:scale-90 transition-transform"
            aria-label="Central de mensagens"
          >
            <Bell size={22} color="#fff" />
          </button>
          <button
            onClick={() => navigate("/perfil")}
            className="w-9 h-9 rounded-full border-2 border-white flex items-center justify-center overflow-hidden bg-[#1565C0] active:scale-90 transition-transform"
            aria-label="Perfil"
          >
            {avatar ? (
              <img src={avatar} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-white font-bold text-sm">{firstLetter}</span>
            )}
          </button>
        </div>
      </header>
      <AppDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} nome={user.nome} cpf={user.cpf} />

      {/* Cards */}
      <main className="flex-1 px-4 pt-3 pb-4 flex flex-col gap-4">
        <button
          onClick={() => navigate("/condutor")}
          className="w-full overflow-hidden rounded-2xl active:scale-[0.98] transition-transform stagger-card"
          style={{ "--stagger-delay": "70ms" } as React.CSSProperties}
        >
          <img src={cardCondutor} alt="Condutor" className="w-full h-auto block" fetchPriority="high" decoding="sync" />
        </button>

        <button
          onClick={() => navigate("/veiculos")}
          className="w-full overflow-hidden rounded-2xl active:scale-[0.98] transition-transform stagger-card"
          style={{ "--stagger-delay": "130ms" } as React.CSSProperties}
        >
          <img src={cardVeiculos} alt="Veículos" className="w-full h-auto block" fetchPriority="high" decoding="sync" />
        </button>

        <button
          onClick={() => navigate("/infracoes")}
          className="w-full overflow-hidden rounded-2xl active:scale-[0.98] transition-transform stagger-card"
          style={{ "--stagger-delay": "190ms" } as React.CSSProperties}
        >
          <img src={cardInfracoes} alt="Infrações" className="w-full h-auto block" fetchPriority="high" decoding="sync" />
        </button>

        <div className="w-full overflow-hidden rounded-2xl cursor-default stagger-card" style={{ "--stagger-delay": "250ms" } as React.CSSProperties}>
          <img src={cardEducacao} alt="Educação" className="w-full h-auto block" fetchPriority="high" decoding="sync" />
        </div>
      </main>

      {/* Footer - full width logos */}
      <footer className="w-full" style={{ backgroundColor: "#F2F3F5" }}>
        <div className="w-full px-0">
          <img src={footerLogos} alt="Serpro, CNH, Ministério dos Transportes, Governo do Brasil" className="w-full h-auto block" style={{ padding: "12px 0" }} fetchPriority="high" decoding="sync" />
        </div>
      </footer>
    </div>
  );
};

export default HomePage;
