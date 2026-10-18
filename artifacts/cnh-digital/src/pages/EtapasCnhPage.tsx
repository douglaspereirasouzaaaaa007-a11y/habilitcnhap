import { useEffect, useState } from "react";
import { ChevronUp, Check, BadgeCheck } from "lucide-react";
import PageHeader from "@/components/PageHeader";

const ETAPAS = [
  "Requerimento",
  "Curso Teórico",
  "Coleta da Foto e Digitais",
  "Exames Médico e Psicológico",
  "Exame Teórico",
  "Curso Prático",
  "Exame Prático",
  "Emissão da CNH",
];

const EtapasCnhPage = () => {
  const [nome, setNome] = useState("CONDUTOR");

  useEffect(() => {
    const stored = localStorage.getItem("cnh_user");
    if (stored) {
      try {
        const u = JSON.parse(stored);
        const first = String(u.nome || "").trim().split(" ")[0];
        if (first) setNome(first.toUpperCase());
      } catch {}
    }
  }, []);

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="PRIMEIRA HABILITAÇÃO" subtitle="Acompanhamento" />

      <main className="flex-1 px-4 pt-4 pb-10 space-y-4">
        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="text-[22px] font-extrabold text-[#1a1a1a]">
            Olá {nome}! <span className="inline-block">👋</span>
          </h2>
          <p className="text-[15px] text-[#3a3a3a] mt-1">
            Você já está <strong>habilitado(a)</strong>! Todas as etapas do seu processo de primeira habilitação foram concluídas com sucesso.
          </p>
        </div>

        <div className="bg-[#E8F5E9] border border-[#2E7D32]/30 rounded-2xl p-4 flex items-start gap-3">
          <BadgeCheck className="text-[#2E7D32] shrink-0 mt-0.5" size={26} />
          <div>
            <p className="text-[15px] font-extrabold text-[#1B5E20]">Processo finalizado</p>
            <p className="text-[14px] text-[#2E7D32]">
              CNH emitida com sucesso. Você já é um condutor habilitado.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between">
            <h3 className="text-[17px] font-extrabold text-[#1a1a1a]">Etapas concluídas (8)</h3>
            <ChevronUp size={22} className="text-[#1565C0]" />
          </div>
          <div className="px-3 pb-4 space-y-2">
            {ETAPAS.map((etapa) => (
              <div
                key={etapa}
                className="flex items-center gap-3 border border-black/10 rounded-xl px-3 py-3 bg-white"
              >
                <div className="w-10 h-10 rounded-full bg-[#2E7D32] flex items-center justify-center shrink-0">
                  <Check size={22} className="text-white" strokeWidth={3} />
                </div>
                <span className="text-[16px] font-extrabold text-[#1a1a1a]">{etapa}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h3 className="text-[18px] font-extrabold text-[#1a1a1a] mb-2">Informação importante</h3>
          <p className="text-[15px] text-[#3a3a3a] leading-relaxed">
            O Detran é obrigado a registrar as informações na base nacional. Se você concluiu alguma etapa e a informação ainda não está atualizada neste aplicativo, registre uma reclamação junto à Ouvidoria do respectivo Detran.
          </p>
        </div>
      </main>
    </div>
  );
};

export default EtapasCnhPage;
