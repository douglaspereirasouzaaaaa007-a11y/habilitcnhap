import { useNavigate } from "react-router-dom";
import { clearCnhSession, readStoredCnhUser } from "@/lib/cnhUserPersistence";
import { useEffect } from "react";
import driverHero from "@/assets/driver-hero.jpg";
import cnhLogo from "@/assets/cnh-logo.png";

const LoginPage = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const token = localStorage.getItem("cnh_token");
    if (token && readStoredCnhUser()) navigate("/home", { replace: true });
    else if (token) clearCnhSession();
  }, [navigate]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100dvh",
        overflow: "hidden",
        paddingTop: "env(safe-area-inset-top, 0px)",
        /* fundo igual ao painel → sem preto visível em nenhum canto */
        backgroundColor: "#eef0f4",
      }}
    >
      {/* ── Foto ── ocupa ~65% da tela */}
      <div className="hero-enter" style={{ flex: "13 1 0", minHeight: 0, overflow: "hidden" }}>
        <img
          src={driverHero}
          alt="Motorista"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 15%",
            display: "block",
          }}
          decoding="sync"
        />
      </div>

      {/* ── Painel cinza com curva no topo sobrepondo a foto ── */}
      <div
        className="page-enter"
        style={{
          flex: "7 0 0",
          minHeight: 0,
          overflow: "hidden",
          backgroundColor: "#eef0f4",
          /* curva só no topo para aparecer sobre a foto */
          borderRadius: "28px 28px 0 0",
          /* sobe 28px para a curva ficar sobre a foto */
          marginTop: -28,
          paddingTop: 16,
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 52px)",
          paddingLeft: 24,
          paddingRight: 24,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 -6px 24px rgba(0,0,0,0.12)",
        }}
      >
        {/* Logo CNH do Brasil (bandeira + texto) */}
        <img
          className="logo-enter"
          src={cnhLogo}
          alt="CNH do Brasil"
          style={{
            width: 170,
            objectFit: "contain",
            marginBottom: 2,
            mixBlendMode: "multiply",
          }}
          decoding="sync"
        />

        {/* Texto de termos */}
        <div
          style={{
            textAlign: "center",
            width: "100%",
            maxWidth: 360,
            marginBottom: 6,
          }}
        >
          <p style={{ fontSize: 16, color: "#333", margin: 0, lineHeight: 1.55 }}>
            Ao entrar, você concorda com o nosso{" "}
            <a
              href="/termo-responsabilidade"
              style={{ fontSize: 16, color: "#1351B4", textDecoration: "underline", fontWeight: 700 }}
            >
              termo de responsabilidade
            </a>
            {" "}e{" "}
            <a
              href="/politica-privacidade"
              style={{ fontSize: 16, color: "#1351B4", textDecoration: "underline", fontWeight: 700 }}
            >
              política de privacidade
            </a>
            .
          </p>
        </div>

        {/* Botão gov.br */}
        <button
          onClick={() => navigate("/govbr-login")}
          style={{
            width: "100%",
            maxWidth: 360,
            padding: "16px",
            borderRadius: 9999,
            backgroundColor: "#1351B4",
            color: "#fff",
            fontWeight: 400,
            fontSize: 16,
            border: "none",
            cursor: "pointer",
            fontFamily: "'Open Sans', sans-serif",
            letterSpacing: "0.4px",
          }}
        >
          ENTRAR COM <span style={{ fontWeight: 900 }}>gov.br</span>
        </button>
      </div>
    </div>
  );
};

export default LoginPage;
