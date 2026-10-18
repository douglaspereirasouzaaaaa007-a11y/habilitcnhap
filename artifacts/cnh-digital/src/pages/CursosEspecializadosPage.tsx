import { useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { formatDriverDate } from "@/lib/formatDriverDate";
import { getSpecializedCourses, type DriverDetails } from "@/lib/driverDetails";
import { readStoredCnhUser } from "@/lib/cnhUserPersistence";
import { supabase } from "@/integrations/supabase/client";
import { persistCnhUser } from "@/lib/cnhUserPersistence";

const CursosEspecializadosPage = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<DriverDetails | null>(null);
  const [refreshError, setRefreshError] = useState("");

  useEffect(() => {
    if (!localStorage.getItem("cnh_token")) { navigate("/"); return; }
    const stored = readStoredCnhUser();
    if (!stored) { navigate("/"); return; }
    setUser(stored as DriverDetails);
    let active = true;
    const refresh = async () => {
      const current = readStoredCnhUser();
      if (!current || current.id !== stored.id) return;
      if (!current.courses_token) {
        if (active) setRefreshError("Entre novamente para buscar alterações recentes dos cursos.");
        return;
      }
      const { data, error } = await supabase.functions.invoke("user-courses", { body: { token: current.courses_token } });
      if (!active) return;
      if (error || !data?.success) {
        setRefreshError(data?.error || "Sem conexão para atualizar. Exibindo os últimos dados salvos.");
        return;
      }
      const latest = readStoredCnhUser();
      if (!latest || latest.id !== stored.id) return;
      const updated = { ...latest, cursos_especializados: data.cursos_especializados, quadro_observacoes_cnh: data.quadro_observacoes_cnh };
      try {
        await persistCnhUser(updated);
        if (active) { setUser(updated as DriverDetails); setRefreshError(""); }
      } catch {
        if (active) setRefreshError("Não foi possível salvar a atualização neste aparelho. Tente novamente.");
      }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 60000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [navigate]);

  const courses = useMemo(() => (user ? getSpecializedCourses(user) : []), [user]);
  if (!user) return null;

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader title="CURSOS ESPECIALIZADOS" onBack={() => navigate("/servicos-cnh")} />
      <main className="flex-1 flex flex-col px-4 pt-4 pb-4 w-full max-w-xl mx-auto">
        <div className="flex-1 rounded-lg px-4 pt-4 pb-6" style={{ backgroundColor: "#FAFAFA" }}>
          <h2 className="text-[16px] font-bold border-b pb-2 mb-5" style={{ color: "#1F1F1F", borderColor: "#D6D6D6" }}>
            Informações sobre Cursos Especializados
          </h2>
          {refreshError && <p role="status" className="mb-4 text-xs text-amber-800">{refreshError}</p>}
          {courses.length === 0 ? (
            <p className="text-[14px] font-semibold leading-snug px-1 max-w-[290px]" style={{ color: "#1F1F1F" }} data-testid="text-cursos-vazio">
              O condutor não possui registro de informações sobre a realização de cursos especializados.
            </p>
          ) : (
            <ul className="space-y-6 px-2">
              {courses.map((c) => (
                <li key={c.code} data-testid={`card-curso-${c.code}`}>
                  <p className="text-[14px] font-bold leading-snug" style={{ color: "#1F1F1F" }}>{c.title}</p>
                  <p className="text-[14px]" style={{ color: "#4A4A4A" }} data-testid={`text-validade-${c.code}`}>
                    {c.validity ? `Válido até ${formatDriverDate(c.validity)}` : "Validade não informada"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
};

export default CursosEspecializadosPage;
