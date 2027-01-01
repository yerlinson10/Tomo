import { useEffect, useRef } from "react";
import { registerBackHandler, type BackHandler } from "../lib/backNavigation";

export function useAndroidBack(
  handler: BackHandler,
  enabled = true,
  priority = 0
): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return registerBackHandler(() => ref.current(), priority);
  }, [enabled, priority]);
}
