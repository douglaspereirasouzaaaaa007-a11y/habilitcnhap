import { useEffect } from "react";
import cnhLogo from "@/assets/cnh-logo.png";

/**
 * Tela branca inicial com logo animada "CNH do BRASIL".
 * Chama onFinish após ~3s.
 */
const SplashScreen = ({ onFinish }: { onFinish: () => void }) => {
  useEffect(() => {
    const t = setTimeout(onFinish, 3000);
    return () => clearTimeout(t);
  }, [onFinish]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "#fff",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        paddingTop: "env(safe-area-inset-top, 0px)",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <style>{`
        @keyframes splashPop {
          0%   { opacity: 0; transform: scale(0.6); }
          60%  { opacity: 1; transform: scale(1.05); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes splashFade {
          0%   { opacity: 0; transform: translateY(14px); }
          100% { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Logo CNH do Brasil */}
      <div style={{ animation: "splashPop 0.9s ease-out both" }}>
        <img
          src={cnhLogo}
          alt="CNH do Brasil"
          style={{ width: 220, objectFit: "contain" }}
          decoding="sync"
        />
      </div>

      {/* Spinner */}
      <div
        style={{
          position: "absolute",
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 32px)",
        }}
      >
        <span
          style={{
            width: 26,
            height: 26,
            border: "3px solid rgba(0,0,0,0.12)",
            borderTopColor: "#1351B4",
            borderRadius: "50%",
            display: "inline-block",
            animation: "spin 1s linear infinite",
          }}
        />
      </div>
    </div>
  );
};

export default SplashScreen;
