import PageHeader from "@/components/PageHeader";

const TermoResponsabilidadePage = () => (
  <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
    <PageHeader title="TERMO DE RESPONSABILIDADE" />
    <main className="flex-1 px-5 pt-6 pb-8">
      <h2 className="text-[17px] font-extrabold text-[#1a1a1a] mb-3">Termo de Responsabilidade</h2>
      <p className="text-[15px] leading-relaxed text-[#3a3a3a]">
        Declaro, para os devidos fins e efeitos legais, serem pessoais e verdadeiras as informações inseridas
        no cadastro da Senatran, sobre as quais assumo todas as responsabilidades, sob pena de incorrer nas
        sanções previstas nos artigos 299 e 307 do Código Penal (falsidade ideológica e falsa identidade).
      </p>
    </main>
  </div>
);

export default TermoResponsabilidadePage;
