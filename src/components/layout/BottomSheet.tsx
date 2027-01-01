import { type ReactNode, useEffect } from "react";
import { X } from "lucide-react";
import { useAndroidBack } from "../../hooks/useAndroidBack";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  maxHeightClass?: string;
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  maxHeightClass = "max-h-[84vh]",
}: BottomSheetProps) {
  useAndroidBack(
    () => {
      onClose();
      return true;
    },
    open,
    50
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "Panel"}
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`animate-sheet-up relative z-10 flex w-full flex-col rounded-t-3xl border-t border-line bg-elevated text-fg safe-bottom ${maxHeightClass}`}
      >
        <div className="flex justify-center pt-3 pb-1.5">
          <div className="h-1 w-11 rounded-full bg-[var(--border)]" />
        </div>
        {title && (
          <div className="flex items-center justify-between border-b border-line px-5 py-2.5">
            <h2 className="font-editorial text-base font-bold tracking-tight">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-fg"
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
