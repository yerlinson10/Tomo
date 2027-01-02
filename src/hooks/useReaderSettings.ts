import { useCallback, useEffect, useState } from "react";
import { DEFAULT_READER_SETTINGS, type ReaderSettings } from "../types/settings";

const STORAGE_KEY = "tomo.reader.settings.v1";

function loadInitialSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_READER_SETTINGS;
    return { ...DEFAULT_READER_SETTINGS, ...(JSON.parse(raw) as Partial<ReaderSettings>) };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadInitialSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
    document.documentElement.setAttribute("data-theme", settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        "content",
        settings.theme === "oled"
          ? "#111413"
          : settings.theme === "sepia"
          ? "#F4ECDC"
          : settings.theme === "eink"
          ? "#EAE9E3"
          : "#FFFFFF"
      );
    }
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  return { settings, updateSettings };
}
