export type ReaderTheme = "light" | "sepia" | "oled" | "eink";
export type ReaderFontFamily = "serif" | "sans" | "mono";

export interface ReaderSettings {
  theme: ReaderTheme;
  fontFamily: ReaderFontFamily;
  fontSizePx: number;
  lineHeight: number;
  marginHorizontalPx: number;
}

export interface AppSettings {
  dictionaryLanguage: string;
  ttsRate: number;
  ttsVoiceUri: string;
  ttsOfflineVoiceId: string;
  ttsOnlineVoiceId: string;
  ttsLang: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  dictionaryLanguage: "es",
  ttsRate: 1,
  ttsVoiceUri: "",
  ttsOfflineVoiceId: "",
  ttsOnlineVoiceId: "online:es-MX-DaliaNeural",
  ttsLang: "es-ES",
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "light",
  fontFamily: "serif",
  fontSizePx: 18,
  lineHeight: 1.6,
  marginHorizontalPx: 22,
};
