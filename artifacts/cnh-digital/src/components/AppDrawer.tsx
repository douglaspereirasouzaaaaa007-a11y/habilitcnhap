import { Mail, ShieldCheck, FileText, Smile, Settings, BookOpen, HelpCircle, Info, LogOut, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import CnhLogoMark from "@/components/CnhLogoMark";

interface AppDrawerProps {
  open: boolean;
  onClose: () => void;
  nome: string;
  cpf: string;
}

const items = [
  { icon: Mail, label: "Central de Mensagens", route: "/central-mensagens" },
  { icon: ShieldCheck, label: "Política de Privacidade", route: "/politica-privacidade" },
  { icon: FileText, label: "Termo de Responsabilidade", route: "/termo-responsabilidade" },
  { icon: Smile, label: "Avaliar", route: null },
  { divider: true },
  { icon: Settings, label: "Preferências", route: null },
  { icon: BookOpen, label: "Tutorial", route: null },
  { icon: HelpCircle, label: "Assistente Virtual", route: null },
  { icon: Info, label: "Sobre a CNH do Brasil", route: null },
] as const;

const AppDrawer = ({ open, onClose, nome, cpf }: AppDrawerProps) => {
  const navigate = useNavigate();

  const handleLogout = () => {
    localStorage.removeItem("cnh_token");
    localStorage.removeItem("cnh_user");
    onClose();
    navigate("/");
  };

  const go = (route: string | null) => {
    if (!route) return;
    onClose();
    setTimeout(() => navigate(route), 50);
  };

  return (
    <>
      {/* backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity ${open ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        onClick={onClose}
      />
      {/* drawer */}
      <aside
        className={`fixed top-0 left-0 z-50 h-[100dvh] w-[82%] max-w-[340px] bg-[#F5F6F8] shadow-2xl transition-transform overflow-y-auto ${open ? "translate-x-0" : "-translate-x-full"}`}
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)" }}
      >
        <div className="px-5 pb-4 flex items-start justify-between">
          <CnhLogoMark size={120} />
          <button onClick={onClose} className="p-1 active:scale-90 transition-transform" aria-label="Fechar menu">
            <X size={22} />
          </button>
        </div>
        <div className="px-5 pb-3">
          <h2 className="font-black text-[20px] leading-tight uppercase text-[#1a1a1a]">{nome || "USUÁRIO"}</h2>
          <p className="text-[15px] text-[#6b6b6b] mt-1">{cpf || "—"}</p>
        </div>
        <div className="border-t border-black/10 mx-5" />

        <nav className="py-2">
          {items.map((it, i) =>
            "divider" in it ? (
              <div key={`d-${i}`} className="border-t border-black/10 mx-5 my-2" />
            ) : (
              <button
                key={it.label}
                onClick={() => go(it.route)}
                className="w-full flex items-center gap-4 px-5 py-3 active:bg-black/5 transition-colors"
              >
                <span className="w-9 h-9 rounded-full bg-[#1a1a1a] text-white flex items-center justify-center shrink-0">
                  <it.icon size={18} strokeWidth={2.2} />
                </span>
                <span className="text-[15px] font-semibold text-[#1a1a1a] text-left">{it.label}</span>
              </button>
            )
          )}
          <div className="border-t border-black/10 mx-5 my-2" />
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-4 px-5 py-3 active:bg-black/5 transition-colors"
          >
            <span className="w-9 h-9 rounded-full bg-[#1a1a1a] text-white flex items-center justify-center shrink-0">
              <LogOut size={18} strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold text-[#1a1a1a] text-left">Sair da Conta</span>
          </button>
        </nav>
      </aside>
    </>
  );
};

export default AppDrawer;
