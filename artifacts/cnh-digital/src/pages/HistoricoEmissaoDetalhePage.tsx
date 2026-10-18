import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PageHeader from "@/components/PageHeader";

interface Emissao {
  data_emissao?: string;
  numero_formulario?: string;
  nome?: string;
  filiacao_mae?: string;
  data_nascimento?: string;
  nacionalidade?: string;
  localidade_nascimento?: string;
  tipo_documento?: string;
  numero_documento?: string;
  orgao_expedidor?: string;
  uf_expedidor?: string;
  numero_registro?: string;
  numero_formulario_renach?: string;
  numero_formulario_cnh?: string;
  categoria?: string;
  validade?: string;
  data_validade?: string;
  primeira_habilitacao?: string;
  municipio_expedidor?: string;
  uf_dominio?: string;
  uf_habilitacao_atual?: string;
  numero_pgu?: string;
  permissionario?: string;
  quadro_observacoes_cnh?: string;
  foto_condutor?: string;
  bloqueios_ativos?: string[];
  pid?: string[];
  habilitacao_estrangeira?: string[];
}

interface UserData extends Emissao {
  cpf?: string;
  registro?: string;
  uf_emissao?: string;
  historico_emissoes?: Emissao[];
}

const Field = ({ label, value }: { label: string; value?: string }) => (
  <div>
    <p className="text-[14px] font-extrabold text-[#1a1a1a] leading-tight">{label}</p>
    <p className="text-[15px] text-[#3a3a3a] uppercase">{value || "—"}</p>
  </div>
);

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-[18px] font-extrabold text-[#1a1a1a] mb-3 border-b border-black/10 pb-2">
    {children}
  </h2>
);

const HistoricoEmissaoDetalhePage = () => {
  const navigate = useNavigate();
  const { idx } = useParams();
  const [user, setUser] = useState<UserData | null>(null);
  const [slide, setSlide] = useState(0);
  const [animDir, setAnimDir] = useState(0); // 1 = vem da direita, -1 = vem da esquerda
  const touchStartX = useRef(0);

  useEffect(() => {
    const stored = localStorage.getItem("cnh_user");
    if (!stored) { navigate("/"); return; }
    setUser(JSON.parse(stored));
  }, [navigate]);

  if (!user) return null;

  const i = Number(idx ?? 0);
  const emissao: Emissao = user.historico_emissoes?.[i] || {};
  const data = emissao.data_emissao || user.data_emissao || "—";

  // Cada slide pega do emissao com fallback no usuário atual
  const d = {
    nome: emissao.nome || user.nome,
    cpf: (user.cpf || "").replace(/\D/g, ""),
    filiacao_mae: emissao.filiacao_mae || user.filiacao_mae,
    data_nascimento: emissao.data_nascimento || user.data_nascimento,
    nacionalidade: emissao.nacionalidade || user.nacionalidade || "BRASILEIRO(A)",
    localidade_nascimento: emissao.localidade_nascimento || user.localidade_nascimento,
    tipo_documento: emissao.tipo_documento || user.tipo_documento || "CARTEIRA IDENTIDADE",
    numero_documento: emissao.numero_documento || user.numero_documento,
    orgao_expedidor: emissao.orgao_expedidor || user.orgao_expedidor,
    uf_expedidor: emissao.uf_expedidor || user.uf_expedidor,
    numero_registro: emissao.numero_registro || user.numero_registro || user.registro,
    numero_formulario_renach: emissao.numero_formulario_renach || user.numero_formulario_renach,
    numero_formulario_cnh: emissao.numero_formulario_cnh || emissao.numero_formulario || user.numero_formulario_cnh,
    categoria: emissao.categoria || user.categoria,
    validade: emissao.data_validade || emissao.validade || user.data_validade,
    primeira_habilitacao: emissao.primeira_habilitacao || user.primeira_habilitacao,
    municipio_expedidor: emissao.municipio_expedidor || user.municipio_expedidor || user.uf_expedidor,
    data_emissao: emissao.data_emissao || user.data_emissao,
    uf_dominio: emissao.uf_dominio || user.uf_dominio || user.uf_emissao,
    uf_habilitacao_atual: emissao.uf_habilitacao_atual || user.uf_habilitacao_atual || emissao.uf_dominio || user.uf_dominio || user.uf_emissao,
    numero_pgu: emissao.numero_pgu || user.numero_pgu || "000000000",
    permissionario: emissao.permissionario || user.permissionario || "Não",
    quadro_observacoes_cnh: emissao.quadro_observacoes_cnh || user.quadro_observacoes_cnh,
    foto_condutor: emissao.foto_condutor || user.foto_condutor,
    bloqueios_ativos: emissao.bloqueios_ativos || user.bloqueios_ativos || [],
    pid: emissao.pid || user.pid || [],
    habilitacao_estrangeira: emissao.habilitacao_estrangeira || user.habilitacao_estrangeira || [],
  };

  const orgaoLinha = [d.numero_documento, d.orgao_expedidor, d.uf_expedidor].filter(Boolean).join(" / ");

  const totalSlides = 4;
  const goTo = (n: number) => {
    const next = Math.max(0, Math.min(totalSlides - 1, n));
    if (next === slide) return;
    setAnimDir(next > slide ? 1 : -1);
    setSlide(next);
  };
  const onTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) goTo(slide + (diff > 0 ? 1 : -1));
  };

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="HISTÓRICO DE EMISSÕES DA CNH" subtitle={`Emitida em ${data}`} />

      <main
        className="flex-1 px-4 pt-4 pb-8"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {slide === 0 && (
          <div key={`s0-${animDir}`} className={`bg-white rounded-2xl shadow-sm p-5 space-y-5 ${animDir === 1 ? 'animate-slide-from-right' : animDir === -1 ? 'animate-slide-from-left' : 'animate-fade-in'}`}>
            <div>
              <SectionTitle>Dados Identificatórios</SectionTitle>
              <div className="space-y-3">
                <Field label="Nome do Condutor" value={d.nome} />
                <Field label="Nome da Mãe" value={d.filiacao_mae} />
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Data de Nascimento" value={d.data_nascimento} />
                  <Field label="CPF do Condutor" value={d.cpf} />
                  <Field label="Nacionalidade" value={d.nacionalidade} />
                  <Field label="Localidade do Nascimento" value={d.localidade_nascimento} />
                </div>
              </div>
            </div>
            <div>
              <SectionTitle>Documento</SectionTitle>
              <div className="space-y-3">
                <Field label="Tipo do Documento" value={d.tipo_documento} />
                <Field label="Número / Órgão Expedidor / UF do Expedidor" value={orgaoLinha} />
              </div>
            </div>
          </div>
        )}

        {slide === 1 && (
          <div key={`s1-${animDir}`} className={`bg-white rounded-2xl shadow-sm p-5 space-y-5 ${animDir === 1 ? 'animate-slide-from-right' : animDir === -1 ? 'animate-slide-from-left' : 'animate-fade-in'}`}>
            <div>
              <SectionTitle>Dados da Habilitação</SectionTitle>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                <Field label="Número do Registro" value={d.numero_registro} />
                <Field label="Número do Formulário RENACH" value={d.numero_formulario_renach} />
                <Field label="Número do Formulário CNH" value={d.numero_formulario_cnh} />
                <Field label="Categoria" value={d.categoria} />
                <Field label="Validade" value={d.validade} />
                <Field label="Primeira Habilitação" value={d.primeira_habilitacao} />
                <Field label="Município / UF Expedidor" value={d.municipio_expedidor} />
                <Field label="Data Emissão" value={d.data_emissao} />
                <Field label="UF Domínio" value={d.uf_dominio} />
                <Field label="UF de Habilitação Atual" value={d.uf_habilitacao_atual} />
                <Field label="Número PGU" value={d.numero_pgu} />
                <Field label="Permissionário" value={d.permissionario} />
                <div className="col-span-2">
                  <Field label="Quadro de Observações CNH" value={d.quadro_observacoes_cnh} />
                </div>
              </div>
            </div>
            <div>
              <SectionTitle>Bloqueios Ativos</SectionTitle>
              {d.bloqueios_ativos.length === 0 ? (
                <p className="text-[15px] text-[#3a3a3a] px-2">Não existem bloqueios ativos</p>
              ) : (
                <ul className="space-y-1 px-2 text-[15px] text-[#3a3a3a]">
                  {d.bloqueios_ativos.map((b, k) => <li key={k}>• {b}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}

        {slide === 2 && (
          <div key={`s2-${animDir}`} className={`bg-white rounded-2xl shadow-sm p-5 space-y-5 ${animDir === 1 ? 'animate-slide-from-right' : animDir === -1 ? 'animate-slide-from-left' : 'animate-fade-in'}`}>
            <div>
              <SectionTitle>PID (Permissão Internacional de Direção)</SectionTitle>
              {d.pid.length === 0 ? (
                <p className="text-[15px] text-[#3a3a3a] px-2">Não há registro de PID</p>
              ) : (
                <ul className="space-y-1 px-2 text-[15px] text-[#3a3a3a]">
                  {d.pid.map((b, k) => <li key={k}>• {b}</li>)}
                </ul>
              )}
            </div>
            <div>
              <SectionTitle>Habilitação Estrangeira</SectionTitle>
              {d.habilitacao_estrangeira.length === 0 ? (
                <p className="text-[15px] text-[#3a3a3a] px-2">Não há registro de Habilitação Estrangeira</p>
              ) : (
                <ul className="space-y-1 px-2 text-[15px] text-[#3a3a3a]">
                  {d.habilitacao_estrangeira.map((b, k) => <li key={k}>• {b}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}

        {slide === 3 && (
          <div key={`s3-${animDir}`} className={`bg-white rounded-2xl shadow-sm p-5 ${animDir === 1 ? 'animate-slide-from-right' : animDir === -1 ? 'animate-slide-from-left' : 'animate-fade-in'}`}>
            <SectionTitle>Foto do Condutor</SectionTitle>
            <div className="flex items-center justify-center py-6">
              {d.foto_condutor ? (
                <img
                  src={d.foto_condutor}
                  alt="Foto do condutor"
                  className="w-[200px] h-[260px] object-cover rounded-md"
                />
              ) : (
                <div className="w-[200px] h-[260px] bg-[#EFEFEF] rounded-md flex items-center justify-center text-center text-[13px] text-[#7a7a7a] px-3">
                  Foto não disponível
                </div>
              )}
            </div>
          </div>
        )}

        {/* dots */}
        <div className="flex justify-center items-center gap-2 mt-5">
          {Array.from({ length: totalSlides }).map((_, k) => (
            <button
              key={k}
              onClick={() => goTo(k)}
              aria-label={`Slide ${k + 1}`}
              className={`h-2.5 rounded-full transition-all ${
                k === slide ? "bg-[#1565C0] w-6" : "bg-[#bfbfbf] w-2.5"
              }`}
            />
          ))}
        </div>
      </main>
    </div>
  );
};

export default HistoricoEmissaoDetalhePage;
