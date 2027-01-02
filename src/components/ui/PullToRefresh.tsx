import { Loader2, RefreshCw } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { triggerEinkRefresh } from "../../lib/eink";
import { haptic } from "../../lib/haptics";

interface PullToRefreshProps {
  scrollRef: RefObject<HTMLElement | null>;
  onRefresh: () => Promise<void> | void;
  children: ReactNode;
}

const THRESHOLD = 62;
const MAX_PULL = 96;

/**
 * Gesto móvil Pull-to-Refresh con resistencia elástica.
 * Solo se activa cuando el contenedor está en scrollTop <= 0.
 */
export function PullToRefresh({
  scrollRef,
  onRefresh,
  children,
}: PullToRefreshProps) {
  const [pullY, setPullY] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const crossedRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (refreshing) return;
    const scroller = scrollRef.current;
    if (!scroller || scroller.scrollTop > 1) return;
    startYRef.current = e.touches[0]?.clientY ?? null;
    crossedRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null || refreshing) return;
    const scroller = scrollRef.current;
    if (!scroller || scroller.scrollTop > 1) {
      startYRef.current = null;
      setPullY(0);
      return;
    }

    const currentY = e.touches[0]?.clientY ?? startYRef.current;
    const rawDelta = currentY - startYRef.current;
    if (rawDelta <= 0) {
      setPullY(0);
      return;
    }

    // Resistencia elástica suave tipo iOS/Android
    const damped = Math.min(MAX_PULL, rawDelta * 0.48);
    if (damped >= THRESHOLD && !crossedRef.current) {
      crossedRef.current = true;
      haptic("light");
    } else if (damped < THRESHOLD) {
      crossedRef.current = false;
    }
    setPullY(damped);
  };

  const handleTouchEnd = async () => {
    if (startYRef.current === null) return;
    startYRef.current = null;

    if (pullY >= THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPullY(46);
      try {
        await onRefresh();
        triggerEinkRefresh("full");
      } finally {
        setRefreshing(false);
        setPullY(0);
      }
    } else {
      setPullY(0);
    }
  };

  const progress = Math.min(1, pullY / THRESHOLD);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
      onTouchCancel={() => {
        startYRef.current = null;
        setPullY(0);
      }}
      className="relative"
    >
      {/* Indicador de pull-to-refresh */}
      <div
        aria-hidden="true"
        className="pointer-events-none flex items-center justify-center overflow-hidden transition-[height,opacity] duration-200"
        style={{
          height: `${pullY}px`,
          opacity: refreshing ? 1 : progress,
        }}
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-canvas text-brand shadow-sm">
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw
              className="h-4 w-4 transition-transform duration-100"
              style={{ transform: `rotate(${Math.round(progress * 210)}deg)` }}
            />
          )}
        </div>
      </div>

      {children}
    </div>
  );
}
