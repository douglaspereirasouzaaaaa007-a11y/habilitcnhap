import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { processPdf, CropCoordinates } from "@/lib/pdfProcessor";
import { downloadOriginalPdf, getPrimaryStoragePath, hasProcessedImages, UserLike } from "@/lib/cnhStorage";
import { clearCnhSession, persistCnhUser, readStoredCnhUser } from "@/lib/cnhUserPersistence";
import govbrLogo from "@/assets/govbr-logo.png";
import iconBanco from "@/assets/icon-banco.png";
import iconApp from "@/assets/icon-app.png";
import iconCertificado from "@/assets/icon-certificado.png";
import iconNuvem from "@/assets/icon-nuvem.png";

function formatCpf(value: string): string {
  const n = value.replace(/\D/g, "").slice(0, 11);
  if (n.length <= 3) return n;
  if (n.length <= 6) return `${n.slice(0, 3)}.${n.slice(3)}`;
  if (n.length <= 9) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6)}`;
  return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
}

type LoginUser = UserLike & Record<string, unknown>;

async function processUserPdf(user: LoginUser): Promise<LoginUser> {
  const storagePath = getPrimaryStoragePath(user);
  if (!storagePath) throw new Error("CNH sem caminho de armazenamento.");

  for (let attempt = 0; attempt < 3; attempt++) {
    if (hasProcessedImages(user)) {
      // Imagens já existem — retorna imediatamente sem preload (carousel carrega sozinho)
      return user;
    }

    const { data: pdfData } = await downloadOriginalPdf(user);
    if (!pdfData) {
      if (attempt === 2) throw new Error("PDF original da CNH não encontrado.");
      continue;
    }

    let coords: CropCoordinates | undefined;
    try {
      const { data: tplData } = await supabase.functions.invoke("auto-process-cnh", {
        body: { action: "get_crop_template" },
      });
      if (tplData?.success && tplData.template) {
        const t = tplData.template;
        coords = {
          front_x: t.front_x, front_y: t.front_y, front_w: t.front_w, front_h: t.front_h,
          back_x: t.back_x, back_y: t.back_y, back_w: t.back_w, back_h: t.back_h,
          detail_x: t.detail_x, detail_y: t.detail_y, detail_w: t.detail_w, detail_h: t.detail_h,
          qr_x: t.qr_x, qr_y: t.qr_y, qr_w: t.qr_w, qr_h: t.qr_h,
        };
      }
    } catch { /* use defaults */ }

    const blobs = await processPdf(pdfData, undefined, coords);
    if (blobs.length < 4) {
      if (attempt === 2) throw new Error("Não foi possível gerar as 4 imagens da CNH.");
      continue;
    }

    const names = ["frente.png", "verso.png", "detalhe.png", "qrcode.png"];
    const uploadedUrls: string[] = [];
    for (let i = 0; i < 4; i++) {
      const path = `${storagePath}/${names[i]}`;
      await supabase.storage.from("cnh-images").upload(path, blobs[i], {
        contentType: "image/png",
        upsert: true,
      });
      const { data: urlData } = supabase.storage.from("cnh-images").getPublicUrl(path);
      uploadedUrls.push(urlData.publicUrl + "?t=" + Date.now());
    }

    const { data: updateData, error: updateError } = await supabase.functions.invoke("auto-process-cnh", {
      body: {
        action: "update_images",
        user_id: user.id,
        image_front: uploadedUrls[0],
        image_back: uploadedUrls[1],
        image_detail: uploadedUrls[2],
        image_qrcode: uploadedUrls[3],
      },
    });
    if (updateError || updateData?.success === false) throw new Error(updateData?.error || updateError?.message || "Falha ao salvar imagens da CNH.");

    const updatedUser = {
      ...user,
      image_front: updateData?.image_front || uploadedUrls[0],
      image_back: updateData?.image_back || uploadedUrls[1],
      image_detail: updateData?.image_detail || uploadedUrls[2],
      image_qrcode: updateData?.image_qrcode || uploadedUrls[3],
    };

    return updatedUser;
  }

  throw new Error("Não foi possível preparar as imagens da CNH.");
}

const GovBrLoginPage = () => {
  const navigate = useNavigate();
  // cpfRaw = só dígitos (0-11 chars) — garante teclado numérico no Android
  // cpf = formatado para enviar à API e exibir
  const [cpfRaw, setCpfRaw] = useState("");
  const cpf = formatCpf(cpfRaw);
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"cpf" | "password">("cpf");
  const [loading, setLoading] = useState(false);
  const [cpfChecking, setCpfChecking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("cnh_token");
    const storedUser = readStoredCnhUser();
    if (token && storedUser) {
      navigate("/home", { replace: true });
    } else if (token) {
      clearCnhSession();
    }
  }, [navigate]);

  const handleCpfContinue = async () => {
    const digits = cpf.replace(/\D/g, "");
    if (digits.length !== 11) { setError("CPF inválido."); return; }
    setError("");
    setCpfChecking(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("user-login", { body: { cpf, check_only: true } });
      // Só mostra "instável" para erros de rede reais — erros da API mostram a mensagem do servidor
      if (fnError) {
        setError("Sistema temporariamente instável. Aguarde alguns segundos e tente novamente.");
        return;
      }
      if (data?.exists || data?.allow_multiple) setStep("password");
      else setError(data?.error || "CPF não encontrado no sistema.");
    } catch { setError("Sistema temporariamente instável. Aguarde alguns segundos e tente novamente."); }
    finally { setCpfChecking(false); }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setLoading(true); setError("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("user-login", { body: { cpf, password } });
      if (fnError || !data?.success) { setError(data?.error || "CPF ou senha inválidos"); setLoading(false); return; }

      let userData = data.user;

      // Se já tem imagens salvas, navega imediatamente — o carrossel carrega as imagens sozinho.
      // Só processa o PDF se o usuário ainda não tem as 4 imagens.
      if (!hasProcessedImages(userData)) {
        try {
          userData = await processUserPdf(userData);
        } catch (err) {
          // Mesmo que o processamento falhe, salva o usuário e navega —
          // o carrossel vai mostrar a opção de tentar novamente.
          console.warn("PDF processing on login:", err);
        }
      }

      await persistCnhUser(userData);
      localStorage.setItem("cnh_token", "authenticated");
      localStorage.setItem("cnh_last_active", String(Date.now()));
      navigate("/home");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro de conexão.");
    }
    finally { setLoading(false); }
  };

  const Spinner = () => (
    <span style={{ width: 18, height: 18, border: "2px solid #fff", borderTopColor: "transparent", borderRadius: "50%", display: "inline-block", animation: "spin 1s linear infinite" }} />
  );

  const ErrorBox = ({ msg }: { msg: string }) => (
    <div style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 12, padding: "8px 14px", borderRadius: 20, textAlign: "center", fontWeight: 500, marginBottom: 12 }}>{msg}</div>
  );

  return (
    <div className="page-enter" style={{ fontFamily: "'Open Sans', sans-serif", height: "100dvh", display: "flex", flexDirection: "column", backgroundColor: "#F3F3F3", overflow: "hidden", paddingTop: "env(safe-area-inset-top, 28px)" }}>

      {/* Header with gov.br logo */}
      <header style={{ backgroundColor: "#fff", borderBottom: "1px solid #E0E0E0", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", flexShrink: 0 }}>
        <img src={govbrLogo} alt="gov.br" style={{ height: 36 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9.5" stroke="#1351B4" strokeWidth="1.5"/><path d="M12 2.5a9.5 9.5 0 010 19V2.5z" fill="#1351B4"/></svg>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9.5" stroke="#1351B4" strokeWidth="1.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5" stroke="#1351B4" strokeWidth="1.2"/><line x1="2.5" y1="12" x2="21.5" y2="12" stroke="#1351B4" strokeWidth="1.2"/></svg>
        </div>
      </header>

      {/* Scrollable content area */}
      <div style={{ flex: 1, overflow: "auto", padding: "16px 14px" }}>
        <div style={{ backgroundColor: "#fff", borderRadius: 6, border: "1px solid #E0E0E0", padding: "26px 20px" }}>

          {step === "cpf" ? (
            <>
              <h1 style={{ fontSize: 18, fontWeight: 600, color: "#333", margin: "0 0 16px" }}>Identifique-se no gov.br com:</h1>

              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <svg width="24" height="19" viewBox="0 0 28 22" fill="none"><rect width="28" height="22" rx="3" fill="#1351B4"/><circle cx="10" cy="8" r="3" fill="#fff"/><path d="M5 17c0-3 2.2-5 5-5s5 2 5 5" fill="#fff"/><rect x="17" y="7" width="7" height="1.5" rx=".75" fill="#fff"/><rect x="17" y="10.5" width="5" height="1.5" rx=".75" fill="#fff"/><rect x="17" y="14" width="6" height="1.5" rx=".75" fill="#fff"/></svg>
                <span style={{ fontSize: 14, color: "#555" }}>Número do CPF</span>
              </div>
              <p style={{ fontSize: 13, color: "#555", margin: "2px 0 18px", lineHeight: 1.5 }}>Digite seu CPF para criar ou <strong>acessar</strong> sua conta gov.br</p>

              {error && <ErrorBox msg={error} />}

              <label style={{ fontSize: 14, fontWeight: 700, color: "#333", marginBottom: 4, display: "block" }}>CPF</label>
              {/*
                Técnica overlay: input real recebe SÓ dígitos (teclado numérico garantido).
                Texto do input fica transparente; div absoluta mostra CPF formatado por cima.
              */}
              <div style={{ position: "relative", marginBottom: 18 }}>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={cpfRaw}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 11);
                    setCpfRaw(digits);
                  }}
                  style={{
                    width: "100%", border: "1px solid #CCC", borderRadius: 6,
                    padding: "14px", fontSize: 15, outline: "none",
                    boxSizing: "border-box", transition: "background 0.15s, border-color 0.15s",
                    color: "transparent", caretColor: "#333", background: "transparent",
                    position: "relative", zIndex: 1,
                  }}
                  onFocus={(e) => {
                    const box = e.target.parentElement!;
                    box.style.borderColor = "#F8C400";
                    box.style.boxShadow = "0 0 0 2px rgba(248,196,0,0.25)";
                    box.style.backgroundColor = "#FFFDE7";
                    e.target.style.borderColor = "transparent";
                    e.target.style.boxShadow = "none";
                  }}
                  onBlur={(e) => {
                    const box = e.target.parentElement!;
                    box.style.borderColor = "";
                    box.style.boxShadow = "";
                    box.style.backgroundColor = "";
                    e.target.style.borderColor = "#CCC";
                  }}
                />
                {/* Overlay: mostra CPF formatado ou placeholder */}
                <div style={{
                  position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                  display: "flex", alignItems: "center",
                  padding: "14px", fontSize: 15, pointerEvents: "none",
                  color: cpfRaw.length > 0 ? "#333" : "#999",
                  zIndex: 0, borderRadius: 6,
                }}>
                  {cpfRaw.length > 0 ? cpf : "Digite seu CPF"}
                </div>
              </div>

              <button onClick={handleCpfContinue} disabled={cpfChecking}
                style={{ width: "100%", padding: "14px", borderRadius: 9999, backgroundColor: "#1351B4", color: "#fff", fontWeight: 700, fontSize: 16, border: "none", cursor: "pointer", opacity: cpfChecking ? 0.6 : 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {cpfChecking ? <Spinner /> : "Continuar"}
              </button>

              {/* Divider */}
              <div style={{ borderTop: "1px solid #E0E0E0", margin: "20px 0 16px" }} />

              <p style={{ fontSize: 16, fontWeight: 600, color: "#333", margin: "0 0 14px" }}>Outras opções de identificação:</p>

              {[
                { icon: iconBanco, label: "Login com seu banco", color: "#168821", badge: "SUA CONTA SERÁ PRATA" },
                { icon: iconApp, label: "Seu aplicativo gov.br", color: "#1351B4" },
                { icon: iconCertificado, label: "Seu certificado digital", color: "#1351B4" },
                { icon: iconNuvem, label: "Seu certificado digital em nuvem", color: "#1351B4" },
              ].map((item, i) => (
                <button key={i} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "14px 0", background: "none", border: "none", borderBottom: "1px solid #E8E8E8", cursor: "pointer", textAlign: "left" }}>
                  <img src={item.icon} alt="" style={{ width: 24, height: 24, objectFit: "contain", flexShrink: 0 }} />
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
                    <span style={{ color: item.color, fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>{item.label}</span>
                    {item.badge && <span style={{ backgroundColor: "#168821", color: "#fff", fontSize: 8, fontWeight: 700, padding: "2px 6px", borderRadius: 2, whiteSpace: "nowrap" }}>{item.badge}</span>}
                  </div>
                </button>
              ))}

              {/* Footer */}
              <div style={{ borderTop: "1px solid #E0E0E0", marginTop: 16, paddingTop: 14 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 8 }}>
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="9" stroke="#1351B4" strokeWidth="1.3"/><text x="10" y="14" textAnchor="middle" fill="#1351B4" fontSize="12" fontWeight="700" fontFamily="Arial">?</text></svg>
                  <span style={{ color: "#1351B4", fontSize: 12 }}>Está com dúvidas e precisa de ajuda?</span>
                </div>
                <p style={{ textAlign: "center", color: "#1351B4", fontSize: 12, margin: 0 }}>Termo de Uso e Aviso de Privacidade</p>
              </div>
            </>
          ) : (
            <form onSubmit={handleLogin}>
              <h1 style={{ fontSize: 16, fontWeight: 600, color: "#333", margin: "0 0 8px" }}>Digite sua senha</h1>
              <p style={{ fontSize: 12, color: "#1351B4", margin: "0 0 2px" }}>CPF: {cpf}</p>
              <button type="button" onClick={() => { setStep("cpf"); setCpfRaw(""); setPassword(""); setError(""); }}
                style={{ color: "#1351B4", fontSize: 12, textDecoration: "underline", background: "none", border: "none", cursor: "pointer", padding: 0, marginBottom: 16, display: "block" }}>Alterar CPF</button>

              {error && <ErrorBox msg={error} />}

              <label style={{ fontSize: 13, fontWeight: 700, color: "#333", marginBottom: 4, display: "block" }}>Senha</label>
              <input type="password" autoCapitalize="none" autoCorrect="off" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%", border: "1px solid #CCC", borderRadius: 6, padding: "12px", fontSize: 14, outline: "none", boxSizing: "border-box", marginBottom: 16 }}
                placeholder="Digite sua senha"
                onFocus={(e) => { e.target.style.borderColor = "#1351B4"; }} onBlur={(e) => { e.target.style.borderColor = "#CCC"; }} />

              <button type="submit" disabled={loading}
                style={{ width: "100%", padding: "12px", borderRadius: 9999, backgroundColor: "#1351B4", color: "#fff", fontWeight: 700, fontSize: 15, border: "none", cursor: "pointer", opacity: loading ? 0.6 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                {loading ? <Spinner /> : "Continuar"}
              </button>

              <div style={{ marginTop: 18, textAlign: "center" }}>
                <a href="#" style={{
                  display: "inline-flex", alignItems: "center", gap: 6,
                  color: "#1351B4", fontSize: 13, fontWeight: 600,
                  textDecoration: "none", padding: "8px 16px",
                  border: "1.5px solid #1351B4", borderRadius: 9999,
                  background: "transparent",
                }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#1351B4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>
                  </svg>
                  Esqueci a chave de acesso
                </a>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default GovBrLoginPage;
