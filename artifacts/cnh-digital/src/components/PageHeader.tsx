import { ChevronLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
}

/**
 * Cabeçalho padrão do app — fundo azul-marinho, botão circular cinza
 * para voltar, cantos inferiores arredondados (como nas screenshots da CNH).
 */
const PageHeader = ({ title, subtitle, onBack, rightSlot }: PageHeaderProps) => {
  const navigate = useNavigate();
  const handleBack = () => (onBack ? onBack() : navigate(-1));

  return (
    <div className="relative" style={{ flexShrink: 0 }}>
      <header
        className="flex items-center gap-3 px-4 pb-5"
        style={{
          backgroundColor: "#0C1B3A",
          paddingTop: "calc(env(safe-area-inset-top, 28px) + 14px)",
          borderBottomLeftRadius: 22,
          borderBottomRightRadius: 22,
        }}
      >
        <button
          onClick={handleBack}
          className="flex items-center justify-center rounded-full active:scale-90 transition-transform shrink-0"
          style={{
            width: 42,
            height: 42,
            backgroundColor: "rgba(255,255,255,0.22)",
          }}
          aria-label="Voltar"
        >
          <ChevronLeft size={24} color="#fff" strokeWidth={2.5} />
        </button>
        <div className="flex-1 min-w-0">
          <h1
            className="text-white font-bold tracking-wide truncate"
            style={{ fontSize: 15, letterSpacing: "0.5px" }}
          >
            {title}
          </h1>
          {subtitle && (
            <p className="text-white/70 text-[11px] truncate" style={{ marginTop: 2 }}>
              {subtitle}
            </p>
          )}
        </div>
        {rightSlot}
      </header>
    </div>
  );
};

export default PageHeader;
