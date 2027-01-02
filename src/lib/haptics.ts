/**
 * Micro-haptics helper for mobile tactile feedback (Android WebView / Capacitor / Tauri).
 * Silently no-ops on desktop browsers or devices without vibration support.
 */
export type HapticStyle = "selection" | "light" | "medium" | "success" | "warning";

const PATTERNS: Record<HapticStyle, number | number[]> = {
  selection: 8,
  light: 12,
  medium: 18,
  success: [10, 45, 16],
  warning: [16, 40, 24],
};

export function haptic(style: HapticStyle = "selection"): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(PATTERNS[style]);
    }
  } catch {
    // Ignore on unsupported environments
  }
}
