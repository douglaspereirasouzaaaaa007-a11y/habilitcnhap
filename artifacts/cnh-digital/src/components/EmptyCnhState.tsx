/**
 * Empty state com o logo "CNH DO BRASIL" e mensagem central.
 */
const CnhLogo = ({ size = 110 }: { size?: number }) => (
  <svg width={size} height={size * 0.5} viewBox="0 0 220 110" aria-hidden>
    {/* CNH em azul */}
    <text x="6" y="68" fontWeight="900" fontSize="58" fill="#0033A0" fontFamily="Arial, sans-serif" letterSpacing="-2">
      CNH
    </text>
    {/* seta amarela */}
    <polygon points="138,18 200,55 138,92" fill="#FFD500" />
    {/* faixa verde "DO BRASIL" */}
    <rect x="22" y="78" width="110" height="22" fill="#009C3B" rx="2" />
    <text x="77" y="95" textAnchor="middle" fontWeight="900" fontSize="14" fill="#fff" fontFamily="Arial, sans-serif" letterSpacing="1">
      DO BRASIL
    </text>
  </svg>
);

const EmptyCnhState = ({ message }: { message: string }) => (
  <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
    <CnhLogo />
    <p className="mt-4 text-sm font-semibold text-foreground/80">{message}</p>
  </div>
);

export default EmptyCnhState;
