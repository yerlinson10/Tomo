import { useCallback, useEffect, useState } from "react";
import { BottomNav, type AppTab } from "./components/layout/BottomNav";
import { useDownloads } from "./hooks/useDownloads";
import { useReaderSettings } from "./hooks/useReaderSettings";
import { dispatchBackPress } from "./lib/backNavigation";
import { api, events } from "./lib/ipc";
import { ExplorePage } from "./pages/ExplorePage";
import { LibraryPage } from "./pages/LibraryPage";
import { ReaderPage } from "./pages/ReaderPage";

declare global {
  interface Window {
    __TOMO_PENDING_EXTERNAL_URI__?: string | null;
    __TOMO_ON_EXTERNAL_FILE__?: (uri: string) => void;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("library");
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [initialJump, setInitialJump] = useState<{
    chapterIndex: number;
    charOffset: number;
  } | null>(null);
  const [libraryRefreshToken, setLibraryRefreshToken] = useState(0);
  const { settings, updateSettings } = useReaderSettings();

  const handleBookReady = useCallback(() => {
    setLibraryRefreshToken((n) => n + 1);
  }, []);

  const { downloads, startDownload, dismiss } = useDownloads(handleBookReady);

  const importExternalUri = useCallback(async (uri: string, fileName?: string | null) => {
    try {
      const book = await api.importBookFromUri(uri, fileName ?? null);
      setLibraryRefreshToken((n) => n + 1);
      setInitialJump(null);
      setOpenBookId(book.id);
    } catch (e) {
      console.error("Failed to import external file:", e);
    }
  }, []);

  // Android back press listener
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

  // Android "Abrir con Tomo" cold start + warm start handlers
  useEffect(() => {
    window.__TOMO_ON_EXTERNAL_FILE__ = (uri: string) => {
      void importExternalUri(uri);
    };

    if (window.__TOMO_PENDING_EXTERNAL_URI__) {
      const uri = window.__TOMO_PENDING_EXTERNAL_URI__;
      window.__TOMO_PENDING_EXTERNAL_URI__ = null;
      void importExternalUri(uri);
    }

    api
      .consumePendingExternalFile()
      .then((pending) => {
        if (pending?.uri) {
          void importExternalUri(pending.uri, pending.fileName);
        }
      })
      .catch(() => {
        // Browser preview fallback
      });

    let unlisten: (() => void) | undefined;
    events
      .onExternalFileReceived((payload) => {
        void importExternalUri(payload.uri, payload.fileName);
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Browser preview fallback
      });

    return () => {
      unlisten?.();
      window.__TOMO_ON_EXTERNAL_FILE__ = undefined;
    };
  }, [importExternalUri]);

  const cycleTheme = useCallback(() => {
    const order = ["light", "sepia", "oled"] as const;
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    updateSettings({ theme: next });
  }, [settings.theme, updateSettings]);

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
          setLibraryRefreshToken((n) => n + 1);
        }}
      />
    );
  }

  return (
    <div className="relative flex h-full flex-col bg-app text-fg">
      <div className={activeTab === "library" ? "h-full" : "hidden"}>
        <LibraryPage
          downloads={downloads}
          refreshToken={libraryRefreshToken}
          theme={settings.theme}
          onCycleTheme={cycleTheme}
          onDismissDownload={dismiss}
          onOpenBook={(id, jump) => {
            setInitialJump(jump ?? null);
            setOpenBookId(id);
          }}
          onGoExplore={() => setActiveTab("explore")}
        />
      </div>
      <div className={activeTab === "explore" ? "h-full" : "hidden"}>
        <ExplorePage
          downloads={downloads}
          onDownload={(book) => {
            void startDownload(
              book.title,
              book.downloadUrl,
              book.format,
              book.sourceId
            );
          }}
          onDismissDownload={dismiss}
          onOpenBook={(id) => {
            setInitialJump(null);
            setOpenBookId(id);
          }}
        />
      </div>
      <BottomNav activeTab={activeTab} onSelect={setActiveTab} />
    </div>
  );
}
