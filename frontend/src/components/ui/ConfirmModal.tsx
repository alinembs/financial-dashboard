interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4">
      <div className="brut-card w-full max-w-md p-6 space-y-4">
        <h2 className="font-display text-lg font-bold uppercase">{title}</h2>
        <p className="font-mono text-sm text-text-muted">{description}</p>
        <div className="flex gap-3 pt-2">
          <button onClick={onCancel} className="brut-btn-secondary flex-1">
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className={destructive ? "brut-btn-destructive flex-1" : "brut-btn-primary flex-1"}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}