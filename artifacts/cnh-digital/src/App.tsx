import { useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as ToasterSonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import BootstrapPage from "./pages/BootstrapPage";
import GovBrLoginPage from "./pages/GovBrLoginPage";
import HomePage from "./pages/HomePage";
import CondutorPage from "./pages/CondutorPage";
import HabilitacaoPage from "./pages/HabilitacaoPage";
import VeiculosPage from "./pages/VeiculosPage";
import VeiculoDetalhePage from "./pages/VeiculoDetalhePage";
import InfracoesPage from "./pages/InfracoesPage";
import InfracoesPorInfratorPage from "./pages/InfracoesPorInfratorPage";
import ExamesToxicologicosPage from "./pages/ExamesToxicologicosPage";
import CredencialEstacionamentoPage from "./pages/CredencialEstacionamentoPage";
import CadastroPositivoPage from "./pages/CadastroPositivoPage";
import CursosEspecializadosPage from "./pages/CursosEspecializadosPage";
import AdminLoginPage from "./pages/AdminLoginPage";
import AdminDashboard from "./pages/AdminDashboard";
import CentralMensagensPage from "./pages/CentralMensagensPage";
import TermoResponsabilidadePage from "./pages/TermoResponsabilidadePage";
import PoliticaPrivacidadePage from "./pages/PoliticaPrivacidadePage";
import PerfilPage from "./pages/PerfilPage";
import InstrutorPage from "./pages/InstrutorPage";
import HistoricoEmissoesPage from "./pages/HistoricoEmissoesPage";
import HistoricoEmissaoDetalhePage from "./pages/HistoricoEmissaoDetalhePage";
import ServicosCnhPage from "./pages/ServicosCnhPage";
import EtapasCnhPage from "./pages/EtapasCnhPage";
import NotFound from "./pages/NotFound";
import { ensureLiveDomain } from "./lib/domainFallback";
import DemoBanner from "./components/DemoBanner";

const queryClient = new QueryClient();

const App = () => {
  useEffect(() => {
    // Sondagem de dominio vivo (fallback automatico anti-takedown).
    ensureLiveDomain().catch(() => {});
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <ToasterSonner />
        <BrowserRouter>
          <DemoBanner />
          <Routes>
            <Route path="/" element={<BootstrapPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/govbr-login" element={<GovBrLoginPage />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/condutor" element={<CondutorPage />} />
            <Route path="/habilitacao" element={<HabilitacaoPage />} />
            <Route path="/veiculos" element={<VeiculosPage />} />
            <Route path="/veiculos/:id" element={<VeiculoDetalhePage />} />
            <Route path="/infracoes" element={<InfracoesPage />} />
            <Route path="/infracoes/infrator" element={<InfracoesPorInfratorPage />} />
            <Route path="/infracoes/veiculo" element={<InfracoesPorInfratorPage />} />
            <Route path="/exames-toxicologicos" element={<ExamesToxicologicosPage />} />
            <Route path="/credencial-estacionamento" element={<CredencialEstacionamentoPage />} />
            <Route path="/cadastro-positivo" element={<CadastroPositivoPage />} />
            <Route path="/cursos-especializados" element={<CursosEspecializadosPage />} />
            <Route path="/central-mensagens" element={<CentralMensagensPage />} />
            <Route path="/termo-responsabilidade" element={<TermoResponsabilidadePage />} />
            <Route path="/politica-privacidade" element={<PoliticaPrivacidadePage />} />
            <Route path="/perfil" element={<PerfilPage />} />
            <Route path="/instrutor" element={<InstrutorPage />} />
            <Route path="/historico-emissoes" element={<HistoricoEmissoesPage />} />
            <Route path="/historico-emissoes/:idx" element={<HistoricoEmissaoDetalhePage />} />
            <Route path="/servicos-cnh" element={<ServicosCnhPage />} />
            <Route path="/etapas-cnh" element={<EtapasCnhPage />} />
            <Route path="/admin-secreto-cnh-m3tr4lh4" element={<AdminLoginPage />} />
            <Route path="/admin-secreto-cnh-m3tr4lh4/dashboard" element={<AdminDashboard />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
