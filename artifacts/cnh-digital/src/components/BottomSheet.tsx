import { useRef, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** Bottom sheet acessível (Radix): foco preso, scroll travado, Escape/fundo fecham, foco restaurado. */
const BottomSheet = ({ open, title, onClose, children, testId }: Props) => {
  const prevFocus = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // Captura o foco durante a renderização, antes do Radix mover o foco para o diálogo.
  if (open && !wasOpen.current && typeof document !== "undefined") {
    prevFocus.current = document.activeElement as HTMLElement | null;
  }
  wasOpen.current = open;

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 animate-fade-in" data-testid={testId} />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            prevFocus.current?.focus?.();
          }}
          className="fixed inset-x-0 bottom-0 z-50 w-full rounded-t-3xl px-5 pt-6 min-h-[55dvh] max-h-[85dvh] overflow-y-auto outline-none"
          style={{ backgroundColor: "#F2F2F2", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 32px)" }}
        >
          <div className="flex items-center justify-between border-b pb-3 mb-4" style={{ borderColor: "#D6D6D6" }}>
            <Dialog.Title className="text-[15px] font-bold" style={{ color: "#1F1F1F" }}>{title}</Dialog.Title>
            <Dialog.Close aria-label="Fechar" className="p-1" data-testid="button-close-sheet">
              <X size={26} color="#555" />
            </Dialog.Close>
          </div>
          <div className="text-[14px] leading-relaxed" style={{ color: "#262626" }}>{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default BottomSheet;
