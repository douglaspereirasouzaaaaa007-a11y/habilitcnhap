import { Users } from "lucide-react";
import PageHeader from "@/components/PageHeader";

const steps = [
  "Verificar se você atende aos requisitos legais",
  "Fazer o requerimento com seus dados pessoais",
  "Ser aprovado em curso específico de instrutor de trânsito",
  "Anexar documentos para análise da Senatran",
];

const requisitos = [
  "Idade mínima de 21 anos",
  "CNH válida há pelo menos 2 anos",
  "Não ter cometido infração gravíssima nos últimos 60 dias",
  "Não ter sofrido cassação da CNH",
  "Certificado de Conclusão do Ensino Médio",
  "Certidão de Antecedentes Criminais",
  "Ser aprovado em curso específico de instrutor de trânsito",
];

const InstrutorPage = () => (
  <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
    <PageHeader title="INSTRUTOR" subtitle="Jornada do instrutor de trânsito" />

    <main className="flex-1 px-4 pt-4 pb-8 space-y-4">
      <section className="bg-white rounded-2xl p-5 shadow-sm">
        <div className="flex items-start gap-4">
          <span className="w-14 h-14 rounded-xl bg-[#E3EEFB] flex items-center justify-center shrink-0">
            <Users size={26} className="text-[#1565C0]" strokeWidth={2.2} />
          </span>
          <h2 className="text-[18px] font-black text-[#1565C0] leading-tight">
            TORNE-SE UM INSTRUTOR DE TRÂNSITO
          </h2>
        </div>
        <p className="text-[15px] leading-relaxed text-[#3a3a3a] mt-4">
          Os instrutores de trânsito desempenham um papel fundamental na formação de condutores seguros e
          conscientes. Siga a jornada de autorização abaixo para se tornar um instrutor habilitado.
        </p>
      </section>

      <button className="w-full bg-[#1565C0] text-white font-extrabold py-4 rounded-full text-[15px] tracking-wide active:scale-[0.98] transition-transform shadow-sm">
        INICIAR JORNADA DE AUTORIZAÇÃO
      </button>

      <section className="bg-white rounded-2xl p-5 shadow-sm">
        <h3 className="text-[17px] font-extrabold text-[#1a1a1a] mb-4">O que você precisa fazer:</h3>
        <ol className="relative">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-4 relative">
              <div className="flex flex-col items-center">
                <div className="w-9 h-9 rounded-full bg-[#1565C0] text-white font-black flex items-center justify-center text-[15px] shrink-0">
                  {i + 1}
                </div>
                {i < steps.length - 1 && <div className="w-[2px] flex-1 bg-[#1565C0]/40 my-1" />}
              </div>
              <p className="text-[15px] text-[#1a1a1a] leading-snug pb-5 pt-1.5 flex-1">{s}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-white rounded-2xl p-5 shadow-sm">
        <h3 className="text-[17px] font-extrabold text-[#1a1a1a] mb-3">Requisitos de Elegibilidade</h3>
        <ul className="space-y-2.5">
          {requisitos.map((r, i) => (
            <li key={i} className="flex gap-2 text-[15px] text-[#1a1a1a]">
              <span className="text-[#1a1a1a] mt-1">•</span>
              <span className="leading-snug">{r}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  </div>
);

export default InstrutorPage;
