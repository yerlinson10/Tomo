import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppMenu } from "./components/layout/AppMenu";
import { BottomNav, type AppTab } from "./components/layout/BottomNav";
import { EinkRefreshOverlay } from "./components/ui/EinkRefreshOverlay";
import { StatusFeedbackModal } from "./components/ui/FeedbackModal";
import { UpdateBanner } from "./components/update/UpdateBanner";
import { UpdateSheet } from "./components/update/UpdateSheet";
import { UpdatedNotice } from "./components/update/UpdatedNotice";
import { useAppUpdate } from "./hooks/useAppUpdate";
import { useDownloads } from "./hooks/useDownloads";
import { useAppSettings } from "./hooks/useAppSettings";
import { useReaderSettings } from "./hooks/useReaderSettings";
import { useReadingStats } from "./hooks/useReadingStats";
import { dispatchBackPress } from "./lib/backNavigation";
import { triggerEinkRefresh } from "./lib/eink";
import { haptic } from "./lib/haptics";
import { api, events } from "./lib/ipc";
import { ExplorePage } from "./pages/ExplorePage";
import { HomePage } from "./pages/HomePage";
import { LibraryPage } from "./pages/LibraryPage";
import { ProgressPage } from "./pages/ProgressPage";
import { ReaderPage } from "./pages/ReaderPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { BookSummary } from "./types/book";

declare global {
  interface Window {
    __TOMO_PENDING_EXTERNAL_URI__?: string | null;
    __TOMO_ON_EXTERNAL_FILE__?: (uri: string) => void;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("home");
  const [tabReselect, setTabReselect] = useState<{ tab: AppTab; nonce: number }>({
    tab: "home",
    nonce: 0,
  });
  const [exploreRequest, setExploreRequest] = useState<{
    query: string;
    nonce: number;
  } | null>(null);
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [initialJump, setInitialJump] = useState<{
    chapterIndex: number;
    charOffset: number;
  } | null>(null);
  const [libraryRefreshToken, setLibraryRefreshToken] = useState(0);
  const [knownBooks, setKnownBooks] = useState<BookSummary[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addedModal, setAddedModal] = useState<{
    title: string;
    bookId: string;
  } | null>(null);
  const seenReadyDownloadsRef = useRef<Set<string>>(new Set());

  const { settings, updateSettings } = useReaderSettings();
  const { settings: appSettings, updateSettings: updateAppSettings } = useAppSettings();
  const { summary, recordReadingActivity, setDailyGoalMinutes } = useReadingStats();
  const isEink = settings.theme === "eink";
  const prevThemeRef = useRef(settings.theme);
  const prevOpenBookRef = useRef<string | null>(null);

  // Refresco completo de tinta al activar el Modo Tinta
  useEffect(() => {
    if (prevThemeRef.current !== "eink" && settings.theme === "eink") {
      const frame = requestAnimationFrame(() => {
        triggerEinkRefresh("full", { force: true });
      });
      prevThemeRef.current = settings.theme;
      return () => cancelAnimationFrame(frame);
    }
    prevThemeRef.current = settings.theme;
  }, [settings.theme]);

  // Refresco completo de tinta al abrir o cerrar un libro
  useEffect(() => {
    if (prevOpenBookRef.current !== openBookId) {
      prevOpenBookRef.current = openBookId;
      if (isEink) {
        triggerEinkRefresh("full");
      }
    }
  }, [openBookId, isEink]);

  const handleBookReady = useCallback(() => {
    setLibraryRefreshToken((n) => n + 1);
  }, []);

  const { downloads, startDownload, dismiss } = useDownloads(handleBookReady);
  const update = useAppUpdate(Boolean(openBookId));

  // Mostrar modal "Añadido" desde cualquier pestaña cuando termina una descarga o importación
  useEffect(() => {
    for (const d of downloads) {
      if (
        d.stage === "ready" &&
        d.bookId &&
        !seenReadyDownloadsRef.current.has(d.downloadId)
      ) {
        seenReadyDownloadsRef.current.add(d.downloadId);
        haptic("success");
        setAddedModal({ title: d.title, bookId: d.bookId });
        dismiss(d.downloadId);
        break;
      }
    }
  }, [downloads, dismiss]);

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
    const order = ["light", "sepia", "oled", "eink"] as const;
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    updateSettings({ theme: next });
  }, [settings.theme, updateSettings]);

  const finishedBooksCount = useMemo(
    () => knownBooks.filter((b) => b.isRead || b.progress >= 0.96).length,
    [knownBooks]
  );

  const handleStartReadingFromProgress = useCallback(() => {
    const recent = knownBooks.find((b) => b.lastReadAt !== null) ?? knownBooks[0];
    if (recent) {
      setInitialJump(null);
      setOpenBookId(recent.id);
    } else {
      setActiveTab("explore");
    }
  }, [knownBooks]);

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      if (tab === activeTab) {
        setTabReselect((prev) => ({ tab, nonce: prev.nonce + 1 }));
      } else {
        setActiveTab(tab);
      }
    },
    [activeTab]
  );

  const handleGoExplore = useCallback((initialQuery?: string) => {
    if (initialQuery !== undefined) {
      setExploreRequest((prev) => ({
        query: initialQuery,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    }
    setActiveTab("explore");
  }, []);

  return (
    <MotionConfig reducedMotion={isEink ? "always" : "user"}>
      <div className="relative flex h-full flex-col overflow-hidden bg-app text-fg">
      {/* Keep main tabs mounted so scroll & search state persist instantaneously */}
      <div className={activeTab === "home" ? "eink-tab-enter h-full" : "hidden"}>
        <HomePage
          books={knownBooks}
          downloads={downloads}
          theme={settings.theme}
          statsSummary={summary}
          reselectNonce={tabReselect.tab === "home" ? tabReselect.nonce : 0}
          onCycleTheme={cycleTheme}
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
          onGoExplore={handleGoExplore}
          onGoLibrary={() => setActiveTab("library")}
          onOpenMenu={() => setMenuOpen(true)}
        />
      </div>

      <div className={activeTab === "library" ? "eink-tab-enter h-full" : "hidden"}>
        <LibraryPage
          downloads={downloads}
          refreshToken={libraryRefreshToken}
          theme={settings.theme}
          statsSummary={summary}
          reselectNonce={tabReselect.tab === "library" ? tabReselect.nonce : 0}
          onCycleTheme={cycleTheme}
          onDismissDownload={dismiss}
          onOpenBook={(id, jump) => {
            setInitialJump(jump ?? null);
            setOpenBookId(id);
          }}
          onGoExplore={() => handleGoExplore()}
          onGoProgress={() => setActiveTab("progress")}
          onBooksLoaded={setKnownBooks}
          onOpenMenu={() => setMenuOpen(true)}
        />
      </div>

      <div className={activeTab === "explore" ? "eink-tab-enter h-full" : "hidden"}>
        <ExplorePage
          onOpenMenu={() => setMenuOpen(true)}
          libraryBooks={knownBooks}
          downloads={downloads}
          externalSearch={exploreRequest}
          reselectNonce={tabReselect.tab === "explore" ? tabReselect.nonce : 0}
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

      <div className={activeTab === "progress" ? "eink-tab-enter h-full" : "hidden"}>
        <ProgressPage
          onOpenMenu={() => setMenuOpen(true)}
          summary={summary}
          booksCount={knownBooks.length}
          finishedBooksCount={finishedBooksCount}
          reselectNonce={tabReselect.tab === "progress" ? tabReselect.nonce : 0}
          onChangeGoal={setDailyGoalMinutes}
          onStartReading={handleStartReadingFromProgress}
        />
      </div>

      <div className={activeTab === "settings" ? "eink-tab-enter h-full" : "hidden"}>
        <SettingsPage
          onOpenMenu={() => setMenuOpen(true)}
          theme={settings.theme}
          readerSettings={settings}
          appSettings={appSettings}
          onUpdateReader={updateSettings}
          onUpdateApp={updateAppSettings}
          currentVersion={update.currentVersion}
          updateStatus={update.status}
          updateError={update.error}
          availableVersion={update.downloaded?.version ?? update.manifest?.version ?? null}
          onCheckUpdate={() => {
            void update.checkNow(true);
          }}
          onInstallUpdate={() => {
            update.openSheet();
          }}
        />
      </div>

      <BottomNav
        activeTab={activeTab}
        streak={summary.streak}
        onSelect={handleSelectTab}
      />

      <AppMenu
        open={menuOpen}
        activeTab={activeTab}
        streak={summary.streak}
        onClose={() => setMenuOpen(false)}
        onSelect={setActiveTab}
      />

      {/* Fluid spring overlay transition when opening/closing the Reader */}
      <AnimatePresence>
        {openBookId && (
          <motion.div
            key={openBookId}
            initial={{ opacity: 0, y: 18, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.99 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="eink-ink-appear fixed inset-0 z-40 bg-app"
          >
            <ReaderPage
              bookId={openBookId}
              initialJump={initialJump}
              settings={settings}
              appSettings={appSettings}
              onUpdateSettings={updateSettings}
              onUpdateAppSettings={updateAppSettings}
              onReadingActivity={recordReadingActivity}
              updateBannerVersion={
                update.readerBannerVisible
                  ? update.downloaded?.version ?? update.manifest?.version ?? null
                  : null
              }
              onOpenUpdate={update.openSheet}
              onClose={() => {
                setOpenBookId(null);
                setInitialJump(null);
                setLibraryRefreshToken((n) => n + 1);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!openBookId && update.status === "ready" && !update.sheetOpen && !update.postponed && (
        <UpdateBanner
          version={update.downloaded?.version ?? update.manifest?.version ?? ""}
          onOpen={update.openSheet}
        />
      )}

      <UpdateSheet
        open={update.sheetOpen}
        status={update.status}
        manifest={update.manifest}
        progress={update.progress}
        error={update.error}
        onInstall={() => {
          void update.install();
        }}
        onPostpone={update.postpone}
      />

      {update.updatedNotice && (
        <UpdatedNotice version={update.updatedNotice} onDismiss={update.dismissNotice} />
      )}

      <StatusFeedbackModal
        open={addedModal !== null}
        variant="added"
        title="Añadido"
        description={
          addedModal
            ? `“${addedModal.title}” se añadió correctamente a tu biblioteca.`
            : ""
        }
        actionLabel="Abrir libro"
        onAction={
          addedModal
            ? () => {
                setInitialJump(null);
                setOpenBookId(addedModal.bookId);
              }
            : undefined
        }
        onClose={() => setAddedModal(null)}
      />

      <EinkRefreshOverlay enabled={isEink} />
      </div>
    </MotionConfig>
  );
}
