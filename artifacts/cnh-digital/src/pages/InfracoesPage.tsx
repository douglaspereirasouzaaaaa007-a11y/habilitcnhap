import { useNavigate } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import { ChevronRight, IdCard, Car } from "lucide-react";

const InfracoesPage = () => {
  const navigate = useNavigate();

  const options = [
    { icon: IdCard, label: "Por Infrator", route: "/infracoes/infrator" },
    { icon: Car, label: "Por Veiculo", route: "/infracoes/veiculo" },
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="INFRAÇÕES" />
      <main className="px-4 py-4">
        <p className="text-sm text-foreground/80 mb-3">
          Selecione uma das opções abaixo para consultar as infrações:
        </p>
        <div className="flex flex-col gap-3">
          {options.map((o) => (
            <button
              key={o.label}
              onClick={() => navigate(o.route)}
              className="flex items-center gap-4 bg-white rounded-xl px-4 py-4 shadow-sm active:scale-[0.98] transition-transform"
            >
              <o.icon size={26} strokeWidth={1.8} style={{ color: "#0C1B3A" }} />
              <span className="flex-1 text-left text-sm font-semibold" style={{ color: "#0C1B3A" }}>
                {o.label}
              </span>
              <ChevronRight size={18} className="text-foreground/40" />
            </button>
          ))}
        </div>
      </main>
    </div>
  );
};

export default InfracoesPage;
