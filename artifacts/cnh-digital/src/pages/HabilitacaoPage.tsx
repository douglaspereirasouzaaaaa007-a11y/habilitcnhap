import { useNavigate } from "react-router-dom";
import { useEffect, useState, useRef, useCallback } from "react";
import { Copy } from "lucide-react";
import { CnhCardIcon, ExportCnhIcon, RemoveCnhIcon } from "@/components/CondutorIcons";
import ImageViewerOverlay from "@/components/ImageViewerOverlay";
import ConfirmRemoveDialog from "@/components/ConfirmRemoveDialog";
import { supabase } from "@/integrations/supabase/client";
import { downloadOriginalPdf, hasProcessedImages, getCnhImageUrls } from "@/lib/cnhStorage";
import { hydrateCnhUser, persistCnhUser, clearCnhSession } from "@/lib/cnhUserPersistence";
import { processPdf, type CropCoordinates } from "@/lib/pdfProcessor";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";

const HabilitacaoPage = () => {
  const navigate = useNavigate();
  const [currentSlide, setCurrentSlide] = useState(0);
  const touchStartX = useRef(0);
  const [animating, setAnimating] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processMsg, setProcessMsg] = useState("");
  const [processError, setProcessError] = useState<string | null>(null);
  const [imagesReady, setImagesReady] = useState(false);
  const [safeImageUrls, setSafeImageUrls] = useState<string[]>([]);
  const [sessionHydrated, setSessionHydrated] = useState(false);
  const retryCountRef = useRef(0);
  const processedRef = useRef(false);
  const [viewer, setViewer] = useState<{ url: string; label: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("cnh_user") || "{}"));

  useEffect(() => {
    let cancelled = false;
    hydrateCnhUser(user).then((hydrated) => {
      if (!cancelled) {
        setUser(hydrated);
        setSessionHydrated(true);
      }
    });
    return () => { cancelled = true; };
    // A hidratação deve acontecer uma única vez para a sessão armazenada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apenas imagens que realmente pertencem ao usuário atual (evita mostrar imagens de outra demo)
  const isDemo = (() => {
    const c = (user?.cpf || user?.username || "").toString().replace(/\D/g, "");
    return c === "12345678910";
  })();
  const ownUrl = useCallback((url?: string | null) => {
    if (!url) return false;
    if (!isDemo) return true;
    // A API devolve os recortes processados da demo como data URLs. São
    // imagens já vinculadas ao usuário autenticado e devem ser exibidas.
    if (url.startsWith("data:image/")) return true;
    return user?.id
      ? url.includes(`/demo/${user.id}/`) || url.includes(`/cnh-users/${user.id}/`)
      : false;
  }, [isDemo, user?.id]);

  useEffect(() => {
    const token = localStorage.getItem("cnh_token");
    if (!token) navigate("/");
  }, [navigate]);

  // Auto-processo: baixa o PDF do storage e renderiza direto no browser via Chrome.
  // Mesmo fluxo do botão "Reprocessar PDF" do admin — confiável em web e APK Android.
  const autoProcess = useCallback(async (force = false) => {
    if (processedRef.current || (!force && hasProcessedImages(user))) return;
    if (!user?.id) {
      setProcessError("Sessão inválida. Faça login novamente.");
      return;
    }

    processedRef.current = true;
    setProcessing(true);
    setProcessError(null);

    const fail = (msg: string) => {
      setProcessError(msg);
      setImagesReady(false);
      setSafeImageUrls([]);
    };

    try {
      // 1. Baixa o PDF original do storage
      setProcessMsg("Buscando PDF da CNH...");
      const { data: pdfBlob } = await downloadOriginalPdf(user);
      if (!pdfBlob) {
        fail("PDF da CNH não encontrado. Acesse o painel administrativo para reprocessar.");
        return;
      }

      // 2. Busca o template de corte ativo (usa padrão se não houver customização)
      let cropCoords: CropCoordinates | undefined;
      try {
        const { data: tmplData } = await supabase.functions.invoke("auto-process-cnh", {
          body: { action: "get_crop_template" },
        });
        if (tmplData?.crop_template) cropCoords = tmplData.crop_template as CropCoordinates;
      } catch { /* usa coordenadas padrão */ }

      // 3. Renderiza o PDF no browser usando o renderizador nativo do Chrome
      //    (mesma engine do botão admin — 100% confiável)
      const blobs = await processPdf(pdfBlob, (_pct, txt) => {
        setProcessMsg(txt);
      }, cropCoords);

      if (!blobs || blobs.length < 4) {
        fail("Não foi possível gerar os 4 recortes do PDF.");
        return;
      }

      // 4. Converte blobs para base64
      setProcessMsg("Salvando imagens...");
      const blobToBase64 = (blob: Blob): Promise<string> =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      const [front, back, detail, qrcode] = await Promise.all(blobs.map(blobToBase64));

      // 5. Salva as imagens no servidor
      const { data: saveData, error: saveErr } = await supabase.functions.invoke("auto-process-cnh", {
        body: {
          action: "save_rendered_images",
          user_id: user.id,
          image_front: front,
          image_back: back,
          image_detail: detail,
          image_qrcode: qrcode,
        },
      });

      if (saveErr || !saveData?.success) {
        fail(saveData?.error || "Erro ao salvar as imagens processadas.");
        return;
      }

      // 6. Atualiza estado local
      const updated = { ...user, image_front: front, image_back: back, image_detail: detail, image_qrcode: qrcode };
      await persistCnhUser(updated);
      setSafeImageUrls([front, back, detail, qrcode]);
      setImagesReady(true);
      setUser(updated);
      retryCountRef.current = 0;
      setProcessError(null);
    } catch (err: unknown) {
      console.error("Auto-process error:", err);
      fail("Erro ao processar CNH. Verifique sua conexão e tente novamente.");
    } finally {
      setProcessing(false);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;

    const prepareImages = async () => {
      if (!sessionHydrated) return;
      setImagesReady(false);

      // A visualização de demonstração usa somente os três recortes do
      // documento; o QR Code não faz parte da prévia.
      const imageFields = isDemo
        ? [user?.image_front, user?.image_back, user?.image_detail]
        : [user?.image_front, user?.image_back, user?.image_detail, user?.image_qrcode];
      const hasOwnImages = imageFields
        .every((u) => ownUrl(u as string));

      if (!hasOwnImages) {
        processedRef.current = false;
        await autoProcess(false);
        return;
      }

      // Exibe imagens imediatamente — sem esperar preload completo
      if (cancelled) return;
      const urls = getCnhImageUrls(user).filter(url => ownUrl(url));
      setSafeImageUrls(urls);
      setImagesReady(true);
      setProcessError(null);
      retryCountRef.current = 0;
    };

    prepareImages();
    return () => { cancelled = true; };
  }, [user, user?.image_front, user?.image_back, user?.image_detail, user?.image_qrcode, user?.id, isDemo, ownUrl, autoProcess, sessionHydrated]);

  const handleManualRetry = useCallback(() => {
    retryCountRef.current = 0;
    processedRef.current = false;
    setProcessError(null);
    autoProcess(true);
  }, [autoProcess]);

  const allSlides = [
    { key: "front", url: safeImageUrls[0] || user.image_front, label: "FRENTE" },
    { key: "back", url: safeImageUrls[1] || user.image_back, label: "VERSO" },
    { key: "detail", url: safeImageUrls[2] || user.image_detail, label: "DETALHE" },
    // QR Code é exclusivo da CNH normal. A demo exibe somente os três recortes.
    ...(!isDemo ? [{ key: "qrcode", url: safeImageUrls[3] || user.image_qrcode, label: "QR CODE" }] : []),
  ];
  // Mantém posição fixa de cada slide; só filtra URLs que não pertencem ao usuário (demo)
  const slides = allSlides.map((s) => ({ ...s, url: ownUrl(s.url) ? s.url : null }));

  const totalSlides = slides.length;

  const goToSlide = (index: number) => {
    if (animating || index === currentSlide) return;
    setAnimating(true);
    setCurrentSlide(index);
    setTimeout(() => setAnimating(false), 350);
  };
  const goNext = () => { if (currentSlide < totalSlides - 1) goToSlide(currentSlide + 1); };
  const goPrev = () => { if (currentSlide > 0) goToSlide(currentSlide - 1); };

  const handleTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX; };
  const handleTouchEnd = (e: React.TouchEvent) => {
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) {
      if (diff > 0) goNext();
      else goPrev();
    }
  };

  const handleExport = async () => {
    const loadingId = toast.loading("Preparando PDF da CNH...");
    try {
      const { data: pdfBlob, error } = await downloadOriginalPdf(user);
      if (!pdfBlob) {
        toast.dismiss(loadingId);
        toast.error("PDF da CNH não encontrado.");
        console.error("Export error:", error);
        return;
      }

      const fileName = `CNH-e.pdf`;

      if (Capacitor.isNativePlatform()) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result as string;
            const idx = result.indexOf(",");
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(pdfBlob);
        });

        await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
          recursive: true,
        });

        const { uri } = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });

        toast.dismiss(loadingId);

        try {
          await Share.share({
            title: fileName,
            text: "CNH Digital",
            url: uri,
            files: [uri],
            dialogTitle: "Exportar CNH em PDF",
          });
          toast.success("PDF pronto para compartilhar.");
        } catch (shareErr: unknown) {
          const message = shareErr instanceof Error ? shareErr.message : "";
          if (message && !/cancel/i.test(message)) {
            console.error("Share error:", shareErr);
            toast.error("Não foi possível abrir o compartilhamento.");
          }
        }
      } else {
        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast.dismiss(loadingId);
        toast.success("PDF pronto para download.");
      }
    } catch (err) {
      console.error("Export error:", err);
      toast.dismiss(loadingId);
      toast.error("Erro ao exportar PDF.");
    }
  };

  const handleRemove = () => {
    // Remove apenas a sessão e os dados baixados neste aparelho — nunca registros do servidor.
    try { clearCnhSession(); } catch { /* ignore */ }
    localStorage.removeItem("cnh_token");
    localStorage.removeItem("cnh_user");
    setConfirmRemove(false);
    toast.success("CNH removida deste aparelho.");
    navigate("/");
  };

  const handleCopyQr = async () => {
    const qr = isDemo ? null : slides.find((s) => s.key === "qrcode")?.url;
    if (!qr) { toast.error("QR Code indisponível para esta CNH."); return; }
    try {
      const response = await fetch(qr);
      if (!response.ok) throw new Error("QR Code indisponível");
      const blob = await response.blob();
      const ClipboardItemCtor = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
      const png = blob.type === "image/png" ? blob : await new Promise<Blob>((resolve, reject) => {
          const img = new Image();
          const objectUrl = URL.createObjectURL(blob);
          img.onload = () => {
            const c = document.createElement("canvas");
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            c.getContext("2d")?.drawImage(img, 0, 0);
            URL.revokeObjectURL(objectUrl);
            c.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/png");
          };
          img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error("Imagem QR ilegível")); };
          img.src = objectUrl;
        });
      if (navigator.clipboard?.write && ClipboardItemCtor) {
        try {
          await navigator.clipboard.write([new ClipboardItemCtor({ "image/png": png })]);
          toast.success("QR Code copiado.");
          return;
        } catch (error) {
          if (!Capacitor.isNativePlatform()) throw error;
        }
      }
      if (Capacitor.isNativePlatform()) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(png);
        });
        const file = await Filesystem.writeFile({ path: `cnh-qr-${Date.now()}.png`, data, directory: Directory.Cache });
        toast.info("Este aparelho não permite copiar a imagem. Escolha como compartilhar o QR Code.");
        await Share.share({ title: "QR Code CNH", files: [file.uri], dialogTitle: "Compartilhar QR Code" });
      } else {
        toast.error("Seu navegador não permite copiar imagens.");
      }
    } catch (err) {
      console.error("Copy QR error:", err);
      toast.error("Não foi possível copiar o QR Code.");
    }
  };

  const now = new Date();
  const dateStr = `${now.toLocaleDateString("pt-BR")} - ${now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;


  return (
    <div className="min-h-[100dvh] flex flex-col animate-fade-in" style={{ backgroundColor: "#EFEFEF" }}>
      <PageHeader
        title="HABILITAÇÃO"
        subtitle={`Atualizado em: ${dateStr}`}
        onBack={() => navigate("/condutor")}
        rightSlot={
          <button
            onClick={() => {
              localStorage.removeItem("cnh_token");
              localStorage.removeItem("cnh_user");
              navigate("/");
            }}
            className="p-1 active:scale-90 transition-transform flex flex-col items-center gap-0.5"
            aria-label="Sair"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span className="text-[9px] font-bold text-white">SAIR</span>
          </button>
        }
      />

      <div className="text-center py-3">
        <p className="text-xs text-muted-foreground">
          Verifique autenticidade do QR Code com o app{" "}
          <a href="#" className="text-primary underline font-semibold">Vio</a>
        </p>
      </div>

      <div className="px-2 mb-4">
        <div onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} className="overflow-hidden relative">
          {processError && !imagesReady ? (
            <div className="flex flex-col items-center justify-center h-72 gap-3 px-4 text-center">
              <p className="text-sm text-destructive font-medium">{processError}</p>
              <button
                onClick={handleManualRetry}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold active:scale-95 transition-transform"
              >
                Tentar novamente
              </button>
            </div>
          ) : !imagesReady ? (
            <div className="flex flex-col items-center justify-center h-72 gap-4">
              <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-muted-foreground text-center">{processMsg || "Carregando imagens..."}</p>
            </div>
          ) : slides.length > 0 ? (
            <div className="w-full overflow-visible relative grid" style={{ minHeight: 480 }}>
              {slides.map((slide, idx) => {
                const offset = idx - currentSlide;
                const isActive = idx === currentSlide;

                return (
                  <div
                    key={slide.key}
                    className="flex flex-col items-center justify-center cnh-carousel-slide"
                    style={{
                      transform: `translateX(${offset * 100}%) scale(${isActive ? 1 : 0.96})`,
                      opacity: isActive ? 1 : 0,
                      pointerEvents: isActive ? "auto" : "none",
                      willChange: "transform, opacity",
                      zIndex: isActive ? 10 : 0,
                      gridArea: "1 / 1",
                    }}
                  >
                    {slide.url ? (
                        <button
                          type="button"
                          onClick={() => setViewer({ url: slide.url as string, label: slide.label })}
                          aria-label={`Ampliar ${slide.label}`}
                          data-testid={`button-view-${slide.key}`}
                          className="relative w-full flex justify-center"
                        >
                          <img
                            src={slide.url}
                            alt={`CNH ${slide.key}`}
                            className="w-full h-auto block"
                            style={{ objectFit: 'contain', imageRendering: 'auto', background: 'transparent' }}
                            fetchPriority="high"
                            loading="eager"
                            decoding="sync"
                            onError={(e) => {
                              const img = e.currentTarget;
                              // 1ª tentativa: remove cache-buster e tenta URL limpa
                              if (img.src.includes("?t=") && !img.dataset.retried) {
                                img.dataset.retried = "1";
                                img.src = img.src.split("?")[0];
                                return;
                              }
                              // Guarda: se a imagem já é base64 do servidor (data:image...),
                              // NÃO reprocessa no browser — isso causaria recortes diferentes
                              // das coordenadas configuradas no painel admin.
                              const storedUrl = slide.url ?? "";
                              if (storedUrl.startsWith("data:image")) {
                                console.warn("[HabilitacaoPage] base64 do servidor falhou ao carregar — ignorando para não sobrescrever recorte do servidor");
                                return;
                              }
                              // 2ª tentativa: reprocessa somente se for URL com possível 404
                              if (!img.dataset.reprocessed) {
                                img.dataset.reprocessed = "1";
                                setImagesReady(false);
                                setSafeImageUrls([]);
                                setProcessMsg("Recarregando imagens...");
                                processedRef.current = false;
                                autoProcess(true);
                              }
                            }}
                          />
                          {isDemo && (
                            <div
                              aria-label="Prévia de demonstração"
                              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden"
                            >
                              <span className="border-4 border-primary/65 text-primary/70 bg-white/20 px-4 py-1 text-3xl font-black tracking-[0.3em] -rotate-12">
                                PRÉVIA
                              </span>
                            </div>
                          )}
                        </button>
                    ) : (
                      <div className="w-full aspect-[3/4] flex flex-col items-center justify-center gap-3">
                        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                        <p className="text-xs text-muted-foreground">Carregando...</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-72 gap-3">
              <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-muted-foreground text-center">Carregando imagens...</p>
            </div>
          )}
        </div>

        {slides.length > 0 && (
          <div className="flex justify-center items-center gap-2 mt-2">
            {Array.from({ length: totalSlides }).map((_, i) => (
              <button
                key={i}
                onClick={() => goToSlide(i)}
                aria-label={`Ir para slide ${i + 1}`}
                data-testid={`button-slide-${i}`}
                className="h-2 rounded-full transition-all duration-300"
                style={{ width: i === currentSlide ? 26 : 8, backgroundColor: i === currentSlide ? "#1A4FB5" : "#C4C4C4" }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Ações — nativo, qualidade infinita */}
      <div className="px-4 flex-1 pb-8 mt-2 w-full max-w-xl mx-auto">
        {[
          { icon: CnhCardIcon, label: "Histórico de emissões da CNH", onClick: () => navigate("/historico-emissoes") },
          { icon: ExportCnhIcon, label: "Exportar", onClick: handleExport },
          { icon: RemoveCnhIcon, label: "Remover", onClick: () => setConfirmRemove(true) },
          { icon: Copy, label: "Copiar QR Code", onClick: handleCopyQr },
        ].map((item, idx) => (
          <button
            key={idx}
            onClick={item.onClick}
            data-testid={`button-action-${idx}`}
            className="flex items-center gap-5 w-full px-6 rounded-xl mb-3 text-left active:scale-[0.98] transition-all duration-150"
            style={{ minHeight: 66, backgroundColor: "#FAFAFA", boxShadow: "0 3px 6px rgba(0,0,0,0.16)" }}
          >
            <item.icon size={24} color="#1A4FB5" />
            <span className="text-[15px] font-semibold" style={{ color: "#1A4FB5" }}>{item.label}</span>
          </button>
        ))}
      </div>

      <ImageViewerOverlay
        url={viewer?.url ?? null}
        label={viewer?.label ?? ""}
        onClose={() => setViewer(null)}
      />
      <ConfirmRemoveDialog open={confirmRemove} onCancel={() => setConfirmRemove(false)} onConfirm={handleRemove} />
    </div>
  );
};

export default HabilitacaoPage;
