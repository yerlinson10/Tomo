export type EinkRefreshMode = "full" | "partial";

type Listener = (mode: EinkRefreshMode) => void;

const listeners = new Set<Listener>();
let lastTriggerTime = 0;

export function isEinkThemeActive(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-theme") === "eink"
  );
}

/**
 * Dispara un refresco visual de pantalla de tinta electrónica.
 * - "full": inversión completo negro → papel (como el refresco de Kindle cada N páginas o al cambiar de vista).
 * - "partial": pulso discreto de contraste (A2 / Regal) para cambios menores o paso de página normal.
 */
export function triggerEinkRefresh(
  mode: EinkRefreshMode = "partial",
  options?: { force?: boolean }
) {
  if (!options?.force && !isEinkThemeActive()) return;
  const now = performance.now();
  // Evita destellos duplicados cuando dos eventos coinciden en el mismo frame
  if (mode === "partial" && now - lastTriggerTime < 90) return;
  lastTriggerTime = now;
  for (const listener of listeners) {
    listener(mode);
  }
}

export function subscribeEinkRefresh(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
