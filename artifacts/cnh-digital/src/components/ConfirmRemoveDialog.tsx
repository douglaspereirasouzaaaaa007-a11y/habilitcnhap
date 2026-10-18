import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props { open: boolean; onCancel: () => void; onConfirm: () => void }

const ConfirmRemoveDialog = ({ open, onCancel, onConfirm }: Props) => (
  <AlertDialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
    <AlertDialogContent className="rounded-2xl max-w-[92vw] sm:max-w-md">
      <AlertDialogHeader>
        <AlertDialogTitle style={{ color: "#1F1F1F" }}>Remover CNH deste aparelho?</AlertDialogTitle>
        <AlertDialogDescription>
          A CNH baixada e a sessão serão apagadas apenas deste aparelho. Seu cadastro e documento não são excluídos —
          basta entrar novamente para baixá-la de novo.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel data-testid="button-cancel-remove">Cancelar</AlertDialogCancel>
        <AlertDialogAction data-testid="button-confirm-remove" onClick={onConfirm} style={{ backgroundColor: "#B42318" }}>
          Remover
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

export default ConfirmRemoveDialog;
