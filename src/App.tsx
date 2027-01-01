import { useEffect, useState } from "react";
import { BottomNav, type AppTab } from "./components/layout/BottomNav";
import { BottomSheet } from "./components/layout/BottomSheet";
import { dispatchBackPress } from "./lib/backNavigation";
import { events } from "./lib/ipc";
import type { ReaderTheme } from "./types/settings";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("library");
  const [theme, setTheme] = useState<ReaderTheme>("light");
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        "content",
        theme === "oled" ? "#000000" : theme === "sepia" ? "#F4ECD8" : "#FAF9F6"
      );
    }
  }, [theme]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    events
      .onAndroidBackPressed(() => {
        dispatchBackPress();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Running in plain browser preview
      });
    return () => {
      unlisten?.();
    };
  }, []);

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line px-4 pb-3 pt-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <h1 className="text-lg font-semibold tracking-tight">Tomo</h1>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium"
          >
            Tema
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-6 pb-24">
        <div className="mx-auto max-w-2xl space-y-2">
          <p className="text-sm text-muted">
            {activeTab === "library"
              ? "Tu biblioteca offline está lista para la Fase 2."
              : "El explorador Gutendex / OPDS llegará en la Fase 5."}
          </p>
        </div>
      </main>

      <BottomNav activeTab={activeTab} onSelect={setActiveTab} />

      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Apariencia">
        <div className="grid grid-cols-3 gap-2 pb-2">
          {(["light", "sepia", "oled"] as ReaderTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTheme(t)}
              className={`rounded-lg border py-3 text-xs font-medium capitalize ${
                theme === t ? "bg-accent border-transparent" : "border-line bg-surface"
              }`}
            >
              {t === "light" ? "Papel" : t === "sepia" ? "Sepia" : "OLED"}
            </button>
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
