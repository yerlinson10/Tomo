export type ReaderTheme = "light" | "sepia" | "oled";
export type ReaderFontFamily = "serif" | "sans" | "mono";

export interface ReaderSettings {
  theme: ReaderTheme;
  fontFamily: ReaderFontFamily;
  fontSizePx: number;
  lineHeight: number;
  marginHorizontalPx: number;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "light",
  fontFamily: "serif",
  fontSizePx: 18,
  lineHeight: 1.6,
  marginHorizontalPx: 22,
};
