import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";

interface Props { url: string | null; label: string; onClose: () => void }

/** Visualizador da imagem inteira (sem recorte) sobre fundo escurecido — Radix Dialog. */
const ImageViewerOverlay = ({ url, label, onClose }: Props) => {
  const open = !!url;
  const prevFocus = useRef<HTMLElement | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Captura o foco durante a renderização, antes do Radix mover o foco para o diálogo.
  if (open && !wasOpen.current && typeof document !== "undefined") {
    prevFocus.current = document.activeElement as HTMLElement | null;
  }
  wasOpen.current = open;

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in" style={{ backgroundColor: "rgba(0,0,0,0.62)" }} />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { e.preventDefault(); btnRef.current?.focus(); }}
          onCloseAutoFocus={(e) => { e.preventDefault(); prevFocus.current?.focus?.(); }}
          onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 px-2 py-6 outline-none animate-fade-in"
          data-testid="overlay-image-viewer"
        >
          <Dialog.Title className="sr-only">{`CNH ${label} ampliada`}</Dialog.Title>
          {url && (
            <img
              src={url}
              alt={`CNH ${label}`}
              className="w-full h-auto max-h-[82dvh] max-w-3xl"
              style={{ objectFit: "contain" }}
            />
          )}
          <Dialog.Close
            ref={btnRef}
            data-testid="button-fechar-viewer"
            className="px-5 py-2 rounded-full text-[14px] font-bold"
            style={{ backgroundColor: "#FAFAFA", color: "#1A4FB5", boxShadow: "0 2px 6px rgba(0,0,0,0.3)" }}
          >
            FECHAR
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default ImageViewerOverlay;
