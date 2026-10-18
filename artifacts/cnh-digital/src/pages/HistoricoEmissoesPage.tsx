import { useEffect, useState } from "react";
import { ChevronRight, ListChecks } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageHeader from "@/components/PageHeader";

interface Emissao {
  data_emissao?: string;
  numero_formulario?: string;
  numero_formulario_cnh?: string;
  numero_registro?: string;
  numero_formulario_renach?: string;
  numero_pgu?: string;
  localidade_nascimento?: string;
  tipo_documento?: string;
  numero_documento?: string;
}

const hasDetailData = (u: any, em: Emissao): boolean => {
  const keys = [
    "numero_registro",
    "numero_formulario_renach",
    "numero_formulario_cnh",
    "numero_pgu",
    "localidade_nascimento",
    "tipo_documento",
    "numero_documento",
    "primeira_habilitacao",
    "municipio_expedidor",
    "foto_condutor",
  ];
  return keys.some((k) => (em as any)?.[k] || u?.[k]);
};

const HistoricoEmissoesPage = () => {
  const navigate = useNavigate();
  const [emissoes, setEmissoes] = useState<Emissao[]>([]);
  const [userData, setUserData] = useState<any>(null);

  useEffect(() => {
    const stored = localStorage.getItem("cnh_user");
    if (!stored) return;
    const u = JSON.parse(stored);
    setUserData(u);
    const list: Emissao[] = Array.isArray(u.historico_emissoes) ? u.historico_emissoes : [];
    if (list.length === 0 && u.data_emissao) {
      list.push({
        data_emissao: u.data_emissao,
        numero_formulario: u.numero_formulario_cnh || u.registro,
      });
    }
    setEmissoes(list);
  }, []);

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="HISTÓRICO DE EMISSÕES DA CNH" />

      <main className="flex-1 px-4 pt-4 pb-8">
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 pt-5 pb-3 border-b border-black/10">
            <h2 className="text-[17px] font-extrabold text-[#1a1a1a]">Histórico de emissões da CNH</h2>
          </div>
          {emissoes.length === 0 ? (
            <p className="px-5 py-8 text-center text-[14px] text-[#7a7a7a]">Nenhuma emissão registrada.</p>
          ) : (
            emissoes.map((em, i) => {
              const enabled = hasDetailData(userData, em);
              return (
                <button
                  key={i}
                  disabled={!enabled}
                  onClick={() => enabled && navigate(`/historico-emissoes/${i}`)}
                  className={`w-full flex items-center gap-3 px-5 py-4 border-b border-black/5 last:border-b-0 text-left transition-colors ${
                    enabled ? "active:bg-black/5" : "opacity-60 cursor-not-allowed"
                  }`}
                >
                  <div className="flex-1">
                    <p className="text-[13px] text-[#7a7a7a]">Emitida em {em.data_emissao || userData?.data_emissao || "—"}</p>
                    <p className="text-[15px] text-[#1a1a1a] font-medium">
                      Número de formulário CNH: {em.numero_formulario_cnh || em.numero_formulario || userData?.numero_formulario_cnh || userData?.registro || "—"}
                    </p>
                    {!enabled && (
                      <p className="text-[12px] text-[#9a9a9a] mt-1">Detalhes indisponíveis para esta emissão</p>
                    )}
                  </div>
                  <ChevronRight size={20} className={enabled ? "text-[#1565C0]" : "text-[#bdbdbd]"} />
                </button>
              );
            })
          )}
          <button
            onClick={() => navigate("/etapas-cnh")}
            className="w-full flex items-center gap-3 px-5 py-4 border-t border-black/10 bg-[#F7FAFF] active:bg-[#E3F2FD] transition-colors text-left"
          >
            <div className="w-10 h-10 rounded-full bg-[#1565C0] flex items-center justify-center shrink-0">
              <ListChecks size={20} className="text-white" />
            </div>
            <div className="flex-1">
              <p className="text-[15px] font-extrabold text-[#1565C0]">Ver etapas da CNH</p>
              <p className="text-[13px] text-[#3a3a3a]">Acompanhe todas as etapas concluídas da sua habilitação</p>
            </div>
            <ChevronRight size={20} className="text-[#1565C0]" />
          </button>
        </div>
      </main>
    </div>
  );
};

export default HistoricoEmissoesPage;
