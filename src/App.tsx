import { useEffect, useState } from "react";
import { BottomNav, type AppTab } from "./components/layout/BottomNav";
import { useReaderSettings } from "./hooks/useReaderSettings";
import { dispatchBackPress } from "./lib/backNavigation";
import { events } from "./lib/ipc";
import { LibraryPage } from "./pages/LibraryPage";
import { ReaderPage } from "./pages/ReaderPage";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("library");
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [initialJump, setInitialJump] = useState<{
    chapterIndex: number;
    charOffset: number;
  } | null>(null);
  const { settings, updateSettings } = useReaderSettings();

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
        // Browser preview fallback
      });
    return () => {
      unlisten?.();
    };
  }, []);

  if (openBookId) {
    return (
      <ReaderPage
        bookId={openBookId}
        initialJump={initialJump}
        settings={settings}
        onUpdateSettings={updateSettings}
        onClose={() => {
          setOpenBookId(null);
          setInitialJump(null);
        }}
      />
    );
  }

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      {activeTab === "library" ? (
        <LibraryPage
          onOpenBook={(id, jump) => {
            setInitialJump(jump ?? null);
            setOpenBookId(id);
          }}
        />
      ) : (
        <div className="flex flex-1 flex-col bg-app text-fg">
          <header className="safe-top border-b border-line px-4 pb-3 pt-4">
            <h1 className="mx-auto max-w-2xl text-lg font-semibold tracking-tight">
              Explorar
            </h1>
          </header>
          <main className="flex-1 px-4 py-12 text-center text-xs text-muted">
            Gutendex y catálogos OPDS se activan en la Fase 5.
          </main>
        </div>
      )}
      <BottomNav activeTab={activeTab} onSelect={setActiveTab} />
    </div>
  );
}
