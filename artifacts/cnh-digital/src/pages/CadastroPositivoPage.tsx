import PageHeader from "@/components/PageHeader";

const CadastroPositivoPage = () => (
  <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
    <PageHeader title="CADASTRO POSITIVO" />
    <main className="p-4">
      <div className="bg-white rounded-xl p-5 shadow-sm">
        <h2 className="text-base font-bold border-b pb-2 mb-3" style={{ color: "#0C1B3A", borderColor: "#E2E2E2" }}>
          Cadastro Positivo do Condutor
        </h2>
        <p className="text-sm text-foreground/85 leading-relaxed">
          O Cadastro Positivo do Condutor é um benefício para motoristas com bom histórico, sem infrações
          graves no último ano. Você está inscrito automaticamente.
        </p>
      </div>
    </main>
  </div>
);

export default CadastroPositivoPage;
