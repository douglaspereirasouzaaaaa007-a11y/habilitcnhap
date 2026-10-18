import { useNavigate } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";
import PageHeader from "@/components/PageHeader";
import BottomSheet from "@/components/BottomSheet";
import { AlteracaoCategoriaIcon, ExamesIcon, CursosIcon } from "@/components/CondutorIcons";
import { formatDriverDate } from "@/lib/formatDriverDate";
import { readStoredCnhUser } from "@/lib/cnhUserPersistence";

interface UserData {
  categoria?: string;
  uf_emissao?: string;
  data_validade?: string;
  data_emissao?: string;
}

const Field = ({ label, value, testId }: { label: string; value: string; testId: string }) => (
  <div>
    <p className="text-[13px] font-bold" style={{ color: "#1F1F1F" }}>{label}</p>
    <p className="text-[14px]" style={{ color: "#4A4A4A" }} data-testid={testId}>{value}</p>
  </div>
);

const Tile = ({ icon, label, onClick, testId }: { icon: ReactNode; label: string; onClick: () => void; testId: string }) => (
  <button
    onClick={onClick}
    data-testid={testId}
    className="rounded-xl flex flex-col items-center justify-center gap-3 active:scale-[0.97] transition-transform"
    style={{ minHeight: 134, padding: "18px 10px", backgroundColor: "#FAFAFA", boxShadow: "0 3px 6px rgba(0,0,0,0.16)" }}
  >
    {icon}
    <span className="text-[12px] font-medium text-center leading-snug whitespace-pre-line" style={{ color: "#1A4FB5" }}>{label}</span>
  </button>
);

const ServicosCnhPage = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserData | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem("cnh_token")) { navigate("/"); return; }
    const stored = readStoredCnhUser();
    if (!stored) { navigate("/"); return; }
    setUser(stored as UserData);
  }, [navigate]);

  if (!user) return null;

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="CONDUTOR" subtitle="Serviços para CNH" onBack={() => navigate("/condutor")} />
      <main className="flex-1 px-4 pt-3 pb-6 w-full max-w-xl mx-auto">
        <div className="bg-white rounded-lg px-4 pt-4 pb-5 mb-4 min-h-[300px]">
          <h2 className="text-[16px] font-bold mb-4 border-b pb-2" style={{ color: "#1F1F1F", borderColor: "#D6D6D6" }}>
            Informações da Habilitação
          </h2>
          <div className="grid grid-cols-2 gap-y-2.5 gap-x-6">
            <Field label="Categoria" value={user.categoria || "—"} testId="text-categoria" />
            <Field label="UF de Emissão" value={user.uf_emissao || "—"} testId="text-uf" />
            <Field label="Data de Validade" value={formatDriverDate(user.data_validade)} testId="text-validade" />
            <Field label="Data de Emissão" value={formatDriverDate(user.data_emissao)} testId="text-emissao" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Tile testId="button-alteracao-categoria" icon={<AlteracaoCategoriaIcon />} label={"ALTERAÇÃO DE\nCATEGORIA"} onClick={() => setInfoOpen(true)} />
          <Tile testId="button-exames" icon={<ExamesIcon />} label={"EXAMES\nTOXICOLÓGICOS"} onClick={() => navigate("/exames-toxicologicos")} />
          <Tile testId="button-cursos" icon={<CursosIcon />} label={"CURSOS\nESPECIALIZADOS"} onClick={() => navigate("/cursos-especializados")} />
        </div>
      </main>

      <BottomSheet open={infoOpen} title="Alteração de categoria" onClose={() => setInfoOpen(false)} testId="sheet-alteracao">
        <p className="mb-3">
          A adição ou mudança de categoria da CNH é solicitada diretamente ao Detran do estado emissor
          {user.uf_emissao ? ` (${user.uf_emissao})` : ""}, pelo site, aplicativo ou atendimento presencial do órgão.
        </p>
        <ul className="space-y-2 list-disc pl-4 mb-3">
          <li>O Detran verifica os requisitos de cada categoria, como idade, tempo de habilitação e ausência de impedimentos.</li>
          <li>Em geral é necessário realizar exames médico e psicológico, aulas e exame prático na nova categoria.</li>
          <li>Para C, D e E também é exigido exame toxicológico.</li>
        </ul>
        <p className="text-[13px]" style={{ color: "#555" }}>
          Este aplicativo não envia a solicitação nem avalia sua elegibilidade. Consulte o Detran para os procedimentos e taxas.
        </p>
      </BottomSheet>
    </div>
  );
};

export default ServicosCnhPage;
