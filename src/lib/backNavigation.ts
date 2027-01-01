export type BackHandler = () => boolean;

const handlers: Array<{ id: number; priority: number; handler: BackHandler }> = [];
let nextId = 1;

/**
 * Registers a back button handler. Higher priority runs first.
 * Returning true consumes the back press and prevents lower handlers / app exit.
 */
export function registerBackHandler(handler: BackHandler, priority = 0): () => void {
  const id = nextId++;
  handlers.push({ id, priority, handler });
  handlers.sort((a, b) => b.priority - a.priority || b.id - a.id);
  return () => {
    const idx = handlers.findIndex((h) => h.id === id);
    if (idx !== -1) handlers.splice(idx, 1);
  };
}

export function dispatchBackPress(): boolean {
  for (const entry of [...handlers]) {
    if (entry.handler()) {
      return true;
    }
  }
  return false;
}

declare global {
  interface Window {
    __TOMO_HANDLE_BACK__?: () => boolean;
  }
}

export function installWindowBackBridge(): void {
  window.__TOMO_HANDLE_BACK__ = () => dispatchBackPress();
}
