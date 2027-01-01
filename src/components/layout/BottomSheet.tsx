import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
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
  maxHeightClass = "max-h-[85vh]",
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

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (info.offset.y > 90 || info.velocity.y > 450) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={title ?? "Panel"}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.9 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.5 }}
            onDragEnd={handleDragEnd}
            className={`relative z-10 flex w-full flex-col rounded-t-3xl border-t border-line bg-elevated text-fg safe-bottom ${maxHeightClass}`}
            style={{ boxShadow: "0 -6px 30px rgba(0,0,0,0.14)" }}
          >
            <div className="flex cursor-grab justify-center pt-3 pb-1.5 active:cursor-grabbing">
              <div className="h-1.5 w-11 rounded-full bg-[var(--border)]" />
            </div>
            {title && (
              <div className="flex items-center justify-between border-b border-line px-5 py-2.5">
                <h2 className="text-base font-bold tracking-tight text-fg">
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
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
