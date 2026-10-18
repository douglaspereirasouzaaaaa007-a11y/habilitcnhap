import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Link } from "react-router-dom";
import BomCondutorSeal from "@/components/BomCondutorSeal";

const BomCondutorDialog = () => (
  <Dialog.Root>
    <Dialog.Trigger asChild>
      <button
        type="button"
        aria-label="Ver selo de bom condutor"
        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
      >
        <BomCondutorSeal size={66} />
      </button>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-48px)] max-w-[370px] max-h-[calc(100dvh-48px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-white px-7 pb-5 pt-12 text-center text-[#222] shadow-xl focus:outline-none">
        <Dialog.Close asChild>
          <button
            type="button"
            aria-label="Fechar aviso do selo"
            className="absolute right-3 top-3 rounded text-[#666] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X size={28} strokeWidth={2.5} />
          </button>
        </Dialog.Close>
        <div className="mb-5 flex justify-center">
          <BomCondutorSeal size={230} />
        </div>
        <Dialog.Title className="text-[18px] font-bold leading-[24px]">
          Parabéns! Você conquistou o selo de bom condutor!
        </Dialog.Title>
        <Dialog.Description className="mt-1 text-[16px] leading-[23px]">
          Você poderá usufruir de vantagens e benefícios oferecidos pelos parceiros do bom condutor.
        </Dialog.Description>
        <p className="mt-5 text-[16px] leading-[23px]">Para saber mais, navegue para:</p>
        <Dialog.Close asChild>
          <Link
            to="/cadastro-positivo"
            className="mt-1 block rounded text-[12px] font-bold uppercase leading-[18px] text-[#367AB4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Acessar Cadastro Positivo &gt; Parceiros do Bom Condutor
          </Link>
        </Dialog.Close>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export default BomCondutorDialog;
