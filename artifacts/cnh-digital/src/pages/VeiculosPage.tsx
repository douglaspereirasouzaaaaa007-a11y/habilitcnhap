import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, HelpCircle, Check } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import EmptyCnhState from "@/components/EmptyCnhState";

interface Veiculo {
  id: string;
  marca_modelo?: string;
  placa?: string;
  ultimo_licenciamento?: string;
  crlv_url?: string | null;
}

const formatNow = () => {
  const d = new Date();
  return `${d.toLocaleDateString("pt-BR")} - ${d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })}`;
};

const VeiculosPage = () => {
  const navigate = useNavigate();
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);

  useEffect(() => {
    const raw = localStorage.getItem("cnh_user");
    if (!raw) return;
    try {
      const u = JSON.parse(raw);
      if (Array.isArray(u?.veiculos)) setVeiculos(u.veiculos);
    } catch {}
  }, []);

  return (
    <div className="min-h-[100dvh] flex flex-col page-enter" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="VEÍCULOS" subtitle={`Atualizada em: ${formatNow()}`} />

      {veiculos.length === 0 ? (
        <EmptyCnhState message="Você não possui veículos" />
      ) : (
        <div className="px-4 pt-4 pb-8 flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-[15px] text-neutral-700">Meu(s) veículo(s)</span>
            <HelpCircle size={22} className="text-[#1565C0]" />
          </div>

          {veiculos.map((v, idx) => (
            <button
              key={v.id || idx}
              onClick={() => navigate(`/veiculos/${v.id || idx}`)}
              className="bg-white rounded-2xl shadow-sm active:scale-[0.99] transition-transform text-left"
              style={{ padding: "16px 16px 14px 16px", animationDelay: `${Math.min(idx, 8) * 55}ms` }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-extrabold text-[16px] text-neutral-900 truncate">
                    {v.marca_modelo || "VEÍCULO"}
                  </p>
                  <p className="text-[14px] text-neutral-600 mt-0.5">
                    Placa: <span className="font-semibold">{v.placa || "—"}</span>
                  </p>
                  <p className="text-[14px] text-[#1565C0] mt-0.5">
                    Último licenciamento: {v.ultimo_licenciamento || "—"}
                  </p>
                </div>
                <ChevronRight size={22} className="text-[#1565C0] shrink-0 mt-1" />
              </div>

              <div className="border-t border-neutral-200 mt-3 pt-3">
                <span
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-semibold text-black"
                  style={{ backgroundColor: "#A6D9A0" }}
                >
                  <Check size={16} strokeWidth={3} /> CRLV-e
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default VeiculosPage;
