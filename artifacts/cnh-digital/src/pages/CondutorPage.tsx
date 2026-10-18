import { useNavigate } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Eye, EyeOff } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import BomCondutorDialog from "@/components/BomCondutorDialog";
import BottomSheet from "@/components/BottomSheet";
import { CnhCardIcon, ServicosIcon, CadastroPositivoIcon, EstacionamentoIcon } from "@/components/CondutorIcons";
import { formatDriverDate } from "@/lib/formatDriverDate";
import { isProvisionalLicense, type DriverDetails } from "@/lib/driverDetails";
import { readStoredCnhUser } from "@/lib/cnhUserPersistence";

type UserData = DriverDetails & {
  nome?: string;
  cpf?: string;
  sexo?: string;
  categoria?: string;
  uf_emissao?: string;
  data_validade?: string;
  data_emissao?: string;
  codigo_seguranca?: string | null;
};

const maskName = (name?: string) => {
  if (!name) return "";
  return name
    .split(" ")
    .filter(Boolean)
    .map((p) => p.charAt(0) + "*".repeat(Math.max(p.length - 1, 1)))
    .join(" ");
};

const maskCpf = (cpf?: string) => {
  if (!cpf) return "";
  const d = cpf.replace(/\D/g, "");
  if (d.length < 11) return cpf;
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
};

const normalizeSexo = (sexo?: string | null, nome?: string | null): string => {
  if (sexo) {
    const s = sexo.trim().toUpperCase().replace(/[^A-Z]/g, "");
    if (["M", "MASC", "MASCULINO", "MALE", "H", "HOMEM"].includes(s)) return "MASCULINO";
    if (["F", "FEM", "FEMININO", "FEMALE", "MULHER"].includes(s)) return "FEMININO";
  }
  if (nome) {
    const primeiro = nome.trim().split(/\s+/)[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return primeiro.endsWith("a") ? "FEMININO" : "MASCULINO";
  }
  return "—";
};

const Field = ({ label, children, full, testId }: { label: string; children: ReactNode; full?: boolean; testId: string }) => (
  <div className={full ? "col-span-2" : ""}>
    <p className="text-[13px] font-bold" style={{ color: "#1F1F1F" }}>{label}</p>
    <div className="text-[14px] tracking-wide" style={{ color: "#4A4A4A" }} data-testid={testId}>{children}</div>
  </div>
);

const Tile = ({ icon, label, onClick, testId }: { icon: ReactNode; label: string; onClick: () => void; testId: string }) => (
  <button
    onClick={onClick}
    data-testid={testId}
    className="rounded-xl flex flex-col items-center justify-center gap-4 active:scale-[0.97] transition-transform"
    style={{ minHeight: 138, padding: "20px 10px", backgroundColor: "#FAFAFA", boxShadow: "0 3px 6px rgba(0,0,0,0.16)" }}
  >
    {icon}
    <span className="text-[12px] font-medium text-center leading-snug whitespace-pre-line" style={{ color: "#1A4FB5" }}>{label}</span>
  </button>
);

const CondutorPage = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserData | null>(null);
  const [ppdOpen, setPpdOpen] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem("cnh_token")) { navigate("/"); return; }
    const stored = readStoredCnhUser();
    if (!stored) { navigate("/"); return; }
    setUser(stored as UserData);
  }, [navigate]);

  if (!user) return null;
  const provisional = isProvisionalLicense(user);
  const code = typeof user.codigo_seguranca === "string" ? user.codigo_seguranca.trim() : "";

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="CONDUTOR" onBack={() => navigate("/home")} />

      <main className="flex-1 px-4 pt-3 pb-6 w-full max-w-xl mx-auto">
        {provisional && (
          <button
            onClick={() => setPpdOpen(true)}
            data-testid="button-ppd-banner"
            className="w-full flex items-center gap-4 rounded-lg px-4 py-2.5 mb-4 text-left active:opacity-80"
            style={{ backgroundColor: "#FFCC00" }}
          >
            <AlertTriangle size={26} fill="#1F1F1F" color="#FFCC00" strokeWidth={2} className="shrink-0" />
            <span className="text-[14px] font-bold leading-snug" style={{ color: "#1F1F1F" }}>
              Você está no período de Permissão para Dirigir. Toque para saber mais.
            </span>
          </button>
        )}

        <div className="relative bg-white rounded-lg px-4 pt-4 pb-5 mb-4">
          {!provisional && (
            <div className="absolute top-3 right-3"><BomCondutorDialog /></div>
          )}
          <h2
            className={`text-[16px] font-bold mb-4 border-b pb-2 ${provisional ? "" : "pr-20"}`}
            style={{ color: "#1F1F1F", borderColor: "#D6D6D6" }}
          >
            Informações do Condutor
          </h2>
          <div className="grid grid-cols-2 gap-y-2.5 gap-x-6">
            <Field label="Nome" full testId="text-nome">{maskName(user.nome)}</Field>
            <Field label="CPF" testId="text-cpf">{maskCpf(user.cpf)}</Field>
            <Field label="Sexo" testId="text-sexo">{normalizeSexo(user.sexo, user.nome)}</Field>
            <Field label="Categoria" testId="text-categoria">{user.categoria || "—"}</Field>
            <Field label="UF de Emissão" testId="text-uf">{user.uf_emissao || "—"}</Field>
            <Field label="Data de Validade" testId="text-validade">{formatDriverDate(user.data_validade)}</Field>
            <Field label="Data de Emissão" testId="text-emissao">{formatDriverDate(user.data_emissao)}</Field>
            {code && (
              <Field label="Número de Segurança CNH" full testId="text-codigo-seguranca">
                <span className="inline-flex items-center gap-2">
                  {showCode ? code : "*".repeat(Math.max(code.length, 8))}
                  <button
                    onClick={() => setShowCode((v) => !v)}
                    aria-label={showCode ? "Ocultar número de segurança" : "Mostrar número de segurança"}
                    aria-pressed={showCode}
                    data-testid="button-toggle-codigo"
                  >
                    {showCode ? <EyeOff size={18} color="#1A4FB5" /> : <Eye size={18} color="#1A4FB5" />}
                  </button>
                </span>
              </Field>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Tile testId="button-cnh" icon={<CnhCardIcon />} label="CNH" onClick={() => navigate("/habilitacao")} />
          <Tile testId="button-servicos" icon={<ServicosIcon />} label="SERVIÇOS PARA CNH" onClick={() => navigate("/servicos-cnh")} />
          <Tile testId="button-cadastro-positivo" icon={<CadastroPositivoIcon />} label="CADASTRO POSITIVO" onClick={() => navigate("/cadastro-positivo")} />
          <Tile testId="button-credencial" icon={<EstacionamentoIcon />} label={"CREDENCIAL DE\nESTACIONAMENTO"} onClick={() => navigate("/credencial-estacionamento")} />
        </div>
      </main>

      <BottomSheet open={ppdOpen} title="Permissão para Dirigir (PPD)" onClose={() => setPpdOpen(false)} testId="sheet-ppd">
        <p className="font-semibold mb-4">
          Você está no período de 1 ano da Permissão para Dirigir. Agora você pode dirigir o veículo na categoria habilitada
          sem o acompanhamento de um instrutor de trânsito. Mas, fique atento! Durante o período você:
        </p>
        <ul className="space-y-3 list-disc pl-4">
          <li>Não poderá cometer NENHUMA infração de natureza grave ou gravíssima.</li>
          <li>Não poderá cometer DUAS ou mais infrações de natureza média.</li>
        </ul>
      </BottomSheet>
    </div>
  );
};

export default CondutorPage;
