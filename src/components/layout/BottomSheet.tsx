import { AnimatePresence, motion, useDragControls, type PanInfo } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAndroidBack } from "../../hooks/useAndroidBack";
import { haptic } from "../../lib/haptics";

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
}: BottomSheetProps) {
  const dragControls = useDragControls();
  const contentRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(false);

  useAndroidBack(
    () => {
      onClose();
      return true;
    },
    open,
    50
  );

  useEffect(() => {
    if (!open) {
      setExpanded(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const canExpandContent = () => {
    const el = contentRef.current;
    if (!el) return true;
    return el.scrollHeight > el.clientHeight + 6;
  };

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    const dy = info.offset.y;
    const vy = info.velocity.y;

    if (!expanded) {
      // Subir la tarjeta -> expandir a pantalla completa
      if (dy < -36 || vy < -280) {
        haptic("selection");
        setExpanded(true);
        return;
      }
      // Bajar la tarjeta -> cerrar
      if (dy > 75 || vy > 380) {
        haptic("selection");
        onClose();
      }
    } else {
      // Desde pantalla completa: arrastre largo o rápido -> cerrar directamente
      if (dy > 150 || vy > 520) {
        haptic("selection");
        onClose();
        return;
      }
      // Arrastre corto hacia abajo -> volver a estado tarjeta
      if (dy > 52 || vy > 240) {
        haptic("selection");
        setExpanded(false);
      }
    }
  };

  // Al intentar hacer scroll hacia arriba en estado tarjeta, expandimos a pantalla completa
  const handleContentTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleContentTouchMove = (e: React.TouchEvent) => {
    if (expanded || touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
    const delta = currentY - touchStartYRef.current;
    if (delta < -22 && canExpandContent()) {
      touchStartYRef.current = null;
      haptic("selection");
      setExpanded(true);
    }
  };

  const handleContentWheel = (e: React.WheelEvent) => {
    if (!expanded && e.deltaY > 12 && canExpandContent()) {
      haptic("selection");
      setExpanded(true);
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
            animate={{ opacity: expanded ? 0.2 : 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="absolute inset-0 bg-black/45"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            layout
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{
              y: { type: "spring", stiffness: 380, damping: 36, mass: 0.9 },
              layout: { type: "spring", stiffness: 360, damping: 34 },
            }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: expanded ? 0.02 : 0.22, bottom: 0.55 }}
            onDragEnd={handleDragEnd}
            className={`eink-sheet-panel eink-ink-appear relative z-10 flex w-full flex-col bg-canvas text-ink safe-bottom ${
              expanded
                ? "h-[100dvh] rounded-t-none border-t-0"
                : "max-h-[76dvh] rounded-t-[24px] border-t border-border"
            }`}
            style={{
              paddingTop: expanded ? "env(safe-area-inset-top, 0px)" : undefined,
              boxShadow: expanded ? "none" : "0 -6px 28px rgba(0, 0, 0, 0.14)",
            }}
          >
            {/* Zona de arrastre: muesca siempre presente + cabecera */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="touch-none select-none"
            >
              <div className="flex cursor-grab justify-center pb-1.5 pt-3 active:cursor-grabbing">
                <div className="h-1.5 w-11 rounded-full bg-border-strong" />
              </div>

              {(title || expanded) && (
                <div className="flex min-h-[44px] items-center gap-2 border-b border-border px-4 py-2">
                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.button
                        key="sheet-back"
                        type="button"
                        initial={{ opacity: 0, x: -10, width: 0 }}
                        animate={{ opacity: 1, x: 0, width: 36 }}
                        exit={{ opacity: 0, x: -10, width: 0 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          haptic("selection");
                          onClose();
                        }}
                        className="btn-icon flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-ink"
                        aria-label="Volver"
                      >
                        <ArrowLeft className="h-5 w-5" />
                      </motion.button>
                    )}
                  </AnimatePresence>

                  {title && (
                    <h2 className="truncate text-base font-bold tracking-tight text-ink">
                      {title}
                    </h2>
                  )}
                </div>
              )}
            </div>

            {/* Contenido: en modo tarjeta promueve a pantalla completa al subir; en pantalla completa scrollea limpio sin scrollbar */}
            <div
              ref={contentRef}
              onTouchStart={handleContentTouchStart}
              onTouchMove={handleContentTouchMove}
              onWheel={handleContentWheel}
              className={`no-scrollbar flex-1 overscroll-contain px-5 py-4 ${
                expanded ? "overflow-y-auto" : "overflow-y-hidden"
              }`}
            >
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
