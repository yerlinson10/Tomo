import { useEffect, useState } from "react";
import { subscribeEinkRefresh, type EinkRefreshMode } from "../../lib/eink";

interface EinkRefreshOverlayProps {
  enabled: boolean;
}

interface FlashState {
  id: number;
  mode: EinkRefreshMode;
}

/**
 * Capa física de Modo Tinta:
 * 1. Grano mate ultra-sutil de microcápsulas de papel electrónico.
 * 2. Overlay de refresco electroforético (flash completo negro/papel o refresco parcial).
 */
export function EinkRefreshOverlay({ enabled }: EinkRefreshOverlayProps) {
  const [flash, setFlash] = useState<FlashState | null>(null);

  useEffect(() => {
    if (!enabled) {
      setFlash(null);
      return;
    }

    let clearTimer: number | null = null;
    const unsubscribe = subscribeEinkRefresh((mode) => {
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
      }
      setFlash((prev) => ({
        id: (prev?.id ?? 0) + 1,
        mode,
      }));
      clearTimer = window.setTimeout(
        () => {
          setFlash(null);
          clearTimer = null;
        },
        mode === "full" ? 280 : 200
      );
    });

    return () => {
      unsubscribe();
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="eink-paper-grain pointer-events-none fixed inset-0 z-[90]"
      />
      {flash && (
        <div
          key={flash.id}
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 z-[100] ${
            flash.mode === "full" ? "eink-flash-full" : "eink-flash-partial"
          }`}
        />
      )}
    </>
  );
}
