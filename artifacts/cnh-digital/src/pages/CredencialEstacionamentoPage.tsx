import PageHeader from "@/components/PageHeader";
import { Accessibility, PersonStanding, CircleParking, Search } from "lucide-react";

const items = [
  { icon: PersonStanding, label: "Credencial de idoso" },
  { icon: Accessibility, label: "Credencial de pessoa com deficiência" },
  { icon: CircleParking, label: "Histórico de emissões" },
  {
    icon: Search,
    label: "Consultar vínculo do veículo\na credencial digital de estacionamento",
  },
];

const CredencialEstacionamentoPage = () => {
  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="CREDENCIAL DE ESTACIONAMENTO" />
      <main className="p-4 space-y-4">
        <div className="bg-white rounded-xl p-5 shadow-sm">
          <h2 className="text-base font-bold border-b pb-2 mb-3" style={{ color: "#0C1B3A", borderColor: "#E2E2E2" }}>
            O que é a Credencial de Estacionamento?
          </h2>
          <p className="text-sm text-foreground/85 leading-relaxed">
            A Credencial de Estacionamento é um documento obrigatório para utilizar as vagas de estacionamento
            destinadas a pessoas idosas ou com deficiência, conforme a Resolução Contran nº 965, de 1
            <a href="#" className="text-primary underline ml-1">… Leia mais</a>
          </p>
        </div>

        <p className="text-xs text-center text-foreground/80 px-2">
          <span className="font-bold">ATENÇÃO</span>: Para a utilização desse serviço você deve possuir conta GOV.BR
          nível prata ou ouro. Para saber mais detalhes sobre os níveis da conta GOV.BR{" "}
          <a href="#" className="text-primary underline font-semibold">toque aqui</a>
        </p>

        <div className="flex flex-col gap-3">
          {items.map((it) => (
            <button
              key={it.label}
              className="flex items-center gap-4 bg-white rounded-xl px-4 py-4 shadow-sm active:scale-[0.98] transition-transform"
            >
              <it.icon size={26} strokeWidth={1.6} style={{ color: "#0C1B3A" }} />
              <span className="text-left text-sm font-semibold whitespace-pre-line" style={{ color: "#0C1B3A" }}>
                {it.label}
              </span>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
};

export default CredencialEstacionamentoPage;
