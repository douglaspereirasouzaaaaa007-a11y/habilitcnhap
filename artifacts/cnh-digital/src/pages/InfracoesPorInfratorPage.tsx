import PageHeader from "@/components/PageHeader";
import EmptyCnhState from "@/components/EmptyCnhState";
import { Filter } from "lucide-react";

const InfracoesPorInfratorPage = () => {
  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader
        title="INFRAÇÕES POR INFRATOR"
        rightSlot={
          <button className="p-2 active:scale-90 transition-transform" aria-label="Filtrar">
            <Filter size={22} color="#fff" />
          </button>
        }
      />

      {/* Filtro azul ativo */}
      <div className="px-0">
        <div className="bg-[#2A4A8E] text-white text-[12px] px-4 py-2.5 leading-tight">
          <p className="font-semibold">Filtro ativo: Não Pagas (A Vencer e Vencidas)</p>
          <p className="opacity-90 text-[11px] mt-0.5">
            Período escolhido: mai/2024 até mai/2026
          </p>
        </div>

        {/* Aviso amarelo SNE */}
        <div className="bg-[#F6C42A] px-4 py-3 text-[12px] text-foreground">
          <p>
            <span className="font-semibold">ⓘ</span> O SNE já está disponível na CDT! Você pode obter desconto de
            40% no pagamento das infrações de trânsito
          </p>
          <div className="text-center mt-2">
            <a href="#" className="font-bold underline">
              Aderir ao SNE
            </a>
          </div>
        </div>
      </div>

      <EmptyCnhState message="Você não possui infrações registradas para o filtro informado" />
    </div>
  );
};

export default InfracoesPorInfratorPage;
