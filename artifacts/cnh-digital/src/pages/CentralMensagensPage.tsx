import { useState } from "react";
import { Mail } from "lucide-react";
import PageHeader from "@/components/PageHeader";

const CentralMensagensPage = () => {
  const [tab, setTab] = useState<"todas" | "nao">("todas");

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="CENTRAL DE MENSAGENS" />

      <main className="flex-1 px-0 pt-0 pb-28">
        <div className="bg-white py-8 flex flex-col items-center justify-center text-center px-6 mt-10 mx-4 rounded-xl">
          <Mail size={56} className="text-[#0C1B3A]/30 mb-3" strokeWidth={1.5} />
          <p className="text-sm font-semibold text-foreground/70">Nenhuma mensagem no momento.</p>
        </div>
      </main>

      <div className="fixed bottom-3 left-3 right-3 bg-[#E7E7E7] rounded-full p-1 flex items-center shadow-md">
        <button
          onClick={() => setTab("todas")}
          className={`flex-1 py-2.5 rounded-full text-[13px] font-bold transition-colors ${tab === "todas" ? "bg-[#1565C0] text-white" : "text-[#666]"}`}
        >
          Ver todas (0)
        </button>
        <button
          onClick={() => setTab("nao")}
          className={`flex-1 py-2.5 rounded-full text-[13px] font-bold transition-colors ${tab === "nao" ? "bg-[#1565C0] text-white" : "text-[#888]"}`}
        >
          Não lidas (0)
        </button>
      </div>
    </div>
  );
};

export default CentralMensagensPage;
