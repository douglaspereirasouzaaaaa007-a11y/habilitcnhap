type P = { size?: number; color?: string };
const B = "#1A4FB5";

export const ExportCnhIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M6 3h11l6 6v6h-7v11H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill={color} />
    <path d="M17 3v7h6M9 14h5M9 18h5" fill="none" stroke="white" strokeWidth="2" />
    <path d="M18 20h11m-4-4 4 4-4 4" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const RemoveCnhIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M8 11h16l-1.4 17H9.4L8 11Zm-2-5h20v3H6Zm6-4h8v3h-8Z" fill={color} />
  </svg>
);

export const CnhCardIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect x="3" y="6" width="26" height="20" rx="2.5" fill={color} />
    <rect x="6" y="9" width="20" height="2" rx="1" fill="#fff" />
    <circle cx="11.5" cy="16" r="2.6" fill="#fff" />
    <path d="M6.8 22.5c.6-2.6 2.4-3.8 4.7-3.8s4.1 1.2 4.7 3.8z" fill="#fff" />
    <rect x="18" y="15" width="7" height="1.8" rx=".9" fill="#fff" />
    <rect x="18" y="19" width="7" height="1.8" rx=".9" fill="#fff" />
  </svg>
);

export const ServicosIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M7 5h7l1.5 4h1L18 5h7l-2 18H9z" fill={color} />
    <rect x="12" y="11" width="8" height="5" rx="1" fill="#fff" />
    <circle cx="23" cy="23" r="6" fill={color} stroke="#fff" strokeWidth="1.5" />
    <path d="M20.2 23l2 2 3.6-3.8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const CadastroPositivoIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="9" r="4.5" fill={color} />
    <path d="M7 27c0-6 4-9.5 9-9.5s9 3.5 9 9.5z" fill={color} />
    <path d="M16 19.5l1.3 2.7 3 .4-2.2 2 .6 3-2.7-1.5-2.7 1.5.6-3-2.2-2 3-.4z" fill="#fff" />
  </svg>
);

export const EstacionamentoIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="12" fill="none" stroke={color} strokeWidth="2.4" />
    <path d="M19.5 10h-7v12h7M12.5 16h6" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const AlteracaoCategoriaIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M5 15L13 7M8 7h5v5" stroke={color} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => (
      <circle key={`${r}${c}`} cx={15 + c * 5} cy={14 + r * 5} r="1.7" fill={color} />
    )))}
    <circle cx="10" cy="24" r="1.7" fill={color} />
    <circle cx="10" cy="19" r="1.7" fill={color} />
  </svg>
);

export const ExamesIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect x="13" y="3" width="6" height="12" rx="1" fill={color} transform="rotate(-20 16 9)" />
    <path d="M20 13a7 7 0 0 1-4 12" stroke={color} strokeWidth="2.4" fill="none" />
    <rect x="7" y="25" width="18" height="3" rx="1" fill={color} />
    <rect x="9" y="19" width="8" height="3" rx="1" fill={color} />
  </svg>
);

export const CursosIcon = ({ size = 32, color = B }: P) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect x="4" y="5" width="24" height="18" rx="1.5" fill={color} />
    <rect x="8" y="9" width="16" height="1.8" fill="#fff" />
    <rect x="8" y="13" width="10" height="1.8" fill="#fff" />
    <circle cx="21" cy="21" r="4" fill={color} stroke="#fff" strokeWidth="1.4" />
    <path d="M18.5 24l-1 5 3.5-2 3.5 2-1-5z" fill={color} />
  </svg>
);
