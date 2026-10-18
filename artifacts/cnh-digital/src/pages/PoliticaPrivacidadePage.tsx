import PageHeader from "@/components/PageHeader";

const PoliticaPrivacidadePage = () => (
  <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
    <PageHeader title="POLÍTICA DE PRIVACIDADE" />
    <main className="flex-1 px-5 pt-6 pb-8">
      <h2 className="text-[17px] font-extrabold text-[#1a1a1a] mb-3">Política de Privacidade</h2>
      <p className="text-[15px] leading-relaxed text-[#3a3a3a]">
        O aplicativo CNH do Brasil respeita a sua privacidade e trata seus dados pessoais conforme a Lei
        Geral de Proteção de Dados (LGPD). As informações coletadas são utilizadas exclusivamente para a
        prestação dos serviços do aplicativo, identificação do condutor e emissão da Carteira Nacional de
        Habilitação Digital. Nenhuma informação é compartilhada com terceiros sem o seu consentimento expresso.
      </p>
    </main>
  </div>
);

export default PoliticaPrivacidadePage;
