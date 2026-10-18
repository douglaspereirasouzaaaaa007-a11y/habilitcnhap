import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, FileText, ListChecks, ParkingCircle, Car, Handshake, Eye, EyeOff } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { toast } from "sonner";
import { hydrateCnhUser } from "@/lib/cnhUserPersistence";

interface Veiculo {
  id: string;
  marca_modelo?: string;
  placa?: string;
  renavam?: string;
  tipo?: string;
  combustivel?: string;
  ano_fabricacao?: string;
  ano_modelo?: string;
  cor?: string;
  ultimo_licenciamento?: string;
  crv_seguranca?: string;
  crlv_url?: string | null;
}

const Field = ({ label, value }: { label: string; value?: string }) => (
  <div>
    <p className="font-bold text-[15px] text-neutral-900">{label}</p>
    <p className="text-[15px] text-neutral-700">{value || "—"}</p>
  </div>
);

const ActionCard = ({
  icon: Icon,
  label,
  onClick,
}: {
  icon: any;
  label: string;
  onClick?: () => void;
}) => (
  <button
    onClick={onClick}
    className="bg-white rounded-2xl shadow-sm p-5 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform min-h-[110px]"
  >
    <Icon size={30} className="text-[#1565C0]" strokeWidth={2} />
    <span className="text-[13px] font-semibold text-[#1565C0] text-center leading-tight">
      {label}
    </span>
  </button>
);

const VeiculoDetalhePage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [veiculo, setVeiculo] = useState<Veiculo | null>(null);
  const [showCrv, setShowCrv] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const raw = localStorage.getItem("cnh_user");
    if (!raw) return;
    try {
      const u = JSON.parse(raw);
      hydrateCnhUser(u).then((hydrated) => {
        if (cancelled) return;
        const list: Veiculo[] = Array.isArray(hydrated?.veiculos) ? hydrated.veiculos as Veiculo[] : [];
        const found =
          list.find((v) => v.id === id) ||
          list[Number(id)] ||
          null;
        setVeiculo(found);
      });
    } catch {}
    return () => { cancelled = true; };
  }, [id]);

  const openCrlv = () => {
    if (!veiculo?.crlv_url) {
      toast.error("Nenhum CRLV anexado para este veículo.");
      return;
    }
    const url = veiculo.crlv_url;
    // data URI → blob URL para funcionar no WebView do Android/iOS
    if (url.startsWith("data:")) {
      try {
        const [header, b64] = url.split(",");
        const mime = header.split(":")[1]?.split(";")[0] ?? "application/pdf";
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, "_blank");
      } catch {
        toast.error("Não foi possível abrir o CRLV.");
      }
    } else {
      window.open(url, "_blank");
    }
  };

  const anoFab = useMemo(() => {
    if (!veiculo) return "";
    const a = veiculo.ano_fabricacao || "";
    const b = veiculo.ano_modelo || "";
    return a && b ? `${a}/${b}` : a || b;
  }, [veiculo]);

  return (
    <div className="min-h-[100dvh] flex flex-col page-enter" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="VEÍCULO" />

      {!veiculo ? (
        <div className="p-6 text-center text-neutral-600">Veículo não encontrado.</div>
      ) : (
        <div className="px-4 pt-4 pb-10 flex flex-col gap-4">
          {/* Card informações */}
          <div className="bg-white rounded-2xl shadow-sm p-5">
            <h2 className="text-[18px] font-extrabold text-neutral-900">
              Informações do Veículo
            </h2>
            <div className="border-t border-neutral-200 mt-3 pt-4 grid grid-cols-2 gap-x-4 gap-y-4">
              <div className="col-span-2">
                <Field label="Marca/Modelo" value={veiculo.marca_modelo} />
              </div>
              <Field label="Placa" value={veiculo.placa} />
              <Field label="Número Renavam" value={veiculo.renavam} />
              <Field label="Tipo" value={veiculo.tipo} />
              <Field label="Combustível" value={veiculo.combustivel} />
              <Field label="Ano Fabricação/Modelo" value={anoFab} />
              <Field label="Cor" value={veiculo.cor} />
              <Field label="Último licenciamento" value={veiculo.ultimo_licenciamento} />
              <div>
                <p className="font-bold text-[15px] text-neutral-900">
                  Número de Segurança CRV
                </p>
                <div className="flex items-center gap-2">
                  <p className="text-[15px] text-neutral-700 tracking-wider">
                    {showCrv ? veiculo.crv_seguranca || "—" : "***********"}
                  </p>
                  <button
                    onClick={() => setShowCrv((s) => !s)}
                    className="text-[#1565C0]"
                    aria-label="Mostrar CRV"
                  >
                    {showCrv ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Grid de ações */}
          <div className="grid grid-cols-2 gap-3">
            <ActionCard
              icon={AlertCircle}
              label="RECALL"
              onClick={() => toast.info("Nenhum recall no momento.")}
            />
            <ActionCard icon={FileText} label="LICENCIAMENTO" onClick={openCrlv} />
            <ActionCard
              icon={ListChecks}
              label={"RESTRIÇÕES E\nINDICADORES"}
              onClick={() => toast.info("Sem restrições ativas.")}
            />
            <ActionCard
              icon={ParkingCircle}
              label={"CREDENCIAL DE\nESTACIONAMENTO"}
              onClick={() => navigate("/credencial-estacionamento")}
            />
            <ActionCard
              icon={Car}
              label="PRINCIPAL CONDUTOR"
              onClick={() => toast.info("Você é o principal condutor.")}
            />
            <ActionCard
              icon={Handshake}
              label="TRANSFERÊNCIA"
              onClick={() => toast.info("Serviço indisponível no momento.")}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default VeiculoDetalhePage;
