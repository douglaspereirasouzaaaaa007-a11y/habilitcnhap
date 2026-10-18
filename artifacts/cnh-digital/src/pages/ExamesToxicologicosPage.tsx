import PageHeader from "@/components/PageHeader";

const ExamesToxicologicosPage = () => {
  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="EXAMES TOXICOLÓGICOS" />
      <main className="p-4">
        <div className="bg-white rounded-xl p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold border-b pb-2" style={{ color: "#0C1B3A", borderColor: "#E2E2E2" }}>
            Informações sobre Exames Toxicológicos
          </h2>

          <Field label="Prazo para realização de novo exame:" value="Não se aplica à categoria da sua CNH" />
          <Field label="Amostra para novo exame coletada em:" value="Não se aplica à categoria da sua CNH" />

          <div>
            <p className="text-sm font-bold text-foreground">Laboratórios credenciados pela Senatran:</p>
            <a href="#" className="text-sm text-primary underline mt-1 inline-block">
              Link para acesso
            </a>
          </div>

          <Field label="Observação:" value="Sem observações" />
        </div>
      </main>
    </div>
  );
};

const Field = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="text-sm font-bold text-foreground">{label}</p>
    <p className="text-sm text-foreground/80 mt-1">{value}</p>
  </div>
);

export default ExamesToxicologicosPage;
