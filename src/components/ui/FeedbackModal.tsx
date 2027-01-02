import { AnimatePresence, motion } from "framer-motion";
import { BadgeCheck, Trash2, X } from "lucide-react";

interface ConfirmDeleteModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteModal({
  open,
  title,
  description,
  confirmLabel = "Eliminar",
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-6">
          <motion.button
            type="button"
            aria-label="Cerrar"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="absolute inset-0 bg-black/45"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-[300px] rounded-[20px] border border-border bg-canvas p-5 text-center shadow-[var(--shadow-pill)]"
          >
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cerrar"
              className="btn-icon absolute left-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-ink-subtle"
            >
              <X className="h-4 w-4" />
            </button>

            <h3 className="mt-2 text-[15px] font-bold text-ink">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {description}
            </p>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={onConfirm}
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rust bg-canvas text-xs font-semibold text-rust transition-transform active:scale-[0.98]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmLabel}</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="btn-soft flex h-10 w-full items-center justify-center rounded-xl text-xs font-semibold"
              >
                Cancelar
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface StatusFeedbackModalProps {
  open: boolean;
  variant: "added" | "removed";
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}

export function StatusFeedbackModal({
  open,
  variant,
  title,
  description,
  actionLabel,
  onAction,
  onClose,
}: StatusFeedbackModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-6">
          <motion.button
            type="button"
            aria-label="Cerrar"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/35"
          />
          <motion.div
            role="status"
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 6 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            className="relative z-10 w-full max-w-[270px] rounded-[20px] border border-border bg-canvas px-5 py-6 text-center shadow-[var(--shadow-pill)]"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="btn-icon absolute left-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-ink-subtle"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center">
              {variant === "added" ? (
                <BadgeCheck className="h-11 w-11 text-brand" strokeWidth={1.8} />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rust text-white">
                  <X className="h-5 w-5" strokeWidth={2.6} />
                </span>
              )}
            </div>

            <h3 className="text-[15px] font-bold text-ink">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {description}
            </p>

            {actionLabel && onAction && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAction();
                }}
                className="btn-primary mt-4 h-9 w-full rounded-full text-xs font-semibold"
              >
                {actionLabel}
              </button>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
