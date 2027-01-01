import { useCallback, useEffect, useRef, useState } from "react";
import { AnnotationsSheet } from "../components/reader/AnnotationsSheet";
import { AppearanceSheet } from "../components/reader/AppearanceSheet";
import { OriginalPdfModal } from "../components/reader/OriginalPdfModal";
import { ReaderChrome } from "../components/reader/ReaderChrome";
import { ReaderViewport } from "../components/reader/ReaderViewport";
import { SearchInBookSheet } from "../components/reader/SearchInBookSheet";
import { SelectionPopover } from "../components/reader/SelectionPopover";
import { TocSheet } from "../components/reader/TocSheet";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { useChapterCache } from "../hooks/useChapterCache";
import { api } from "../lib/ipc";
import type { BookAnnotations, Highlight } from "../types/annotation";
import type { BookDetail } from "../types/book";
import type { ReaderSettings } from "../types/settings";

interface ReaderPageProps {
  bookId: string;
  initialJump?: { chapterIndex: number; charOffset: number } | null;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

export function ReaderPage({
  bookId,
  initialJump,
  settings,
  onUpdateSettings,
  onClose,
}: ReaderPageProps) {
  const [detail, setDetail] = useState<BookDetail | null>(null);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [initialOffset, setInitialOffset] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [annotationsOpen, setAnnotationsOpen] = useState(false);
  const [originalPdfOpen, setOriginalPdfOpen] = useState(false);
  const [annotations, setAnnotations] = useState<BookAnnotations>({
    bookmarks: [],
    highlights: [],
  });
  const [pendingSelection, setPendingSelection] = useState<{
    startOffset: number;
    endOffset: number;
    selectedText: string;
  } | null>(null);
  const [editingHighlight, setEditingHighlight] = useState<Highlight | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pageInfo, setPageInfo] = useState({
    pageIndex: 0,
    pageCount: 1,
    charOffset: 0,
    pdfPage: 1,
  });
  const [jumpRequest, setJumpRequest] = useState<{ id: number; charOffset: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const totalChapters = detail?.book.totalChapters ?? 0;
  const { chapter, loading, error, loadChapter, updateCurrentChapterAnnotations } =
    useChapterCache(bookId, totalChapters);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 1800);
  }, []);

  const refreshAnnotations = useCallback(async () => {
    try {
      const data = await api.listBookAnnotations(bookId);
      setAnnotations(data);
    } catch {
      // Ignore
    }
  }, [bookId]);

  // Back button closes selection popover / chrome before returning to Library
  useAndroidBack(
    () => {
      if (pendingSelection || editingHighlight) {
        setPendingSelection(null);
        setEditingHighlight(null);
        window.getSelection()?.removeAllRanges();
        return true;
      }
      if (chromeVisible) {
        setChromeVisible(false);
        return true;
      }
      onClose();
      return true;
    },
    true,
    10
  );

  // Fetch book detail + TOC + annotations
  useEffect(() => {
    let active = true;
    api
      .getBookDetail(bookId)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        const startCh = initialJump ? initialJump.chapterIndex : res.book.currentChapter;
        const startOff = initialJump ? initialJump.charOffset : res.book.currentOffset;
        setChapterIndex(startCh);
        setInitialOffset(startOff);
        if (initialJump) {
          setJumpRequest({ id: Date.now(), charOffset: startOff });
        }
      })
      .catch(() => {
        // Error surfaced by chapter load
      });
    void refreshAnnotations();
    return () => {
      active = false;
    };
  }, [bookId, initialJump, refreshAnnotations]);

  useEffect(() => {
    if (!detail) return;
    void loadChapter(chapterIndex);
  }, [detail, chapterIndex, loadChapter]);

  const computeProgress = useCallback(
    (chIdx: number, pgIdx: number, pgCount: number) => {
      if (totalChapters <= 0) return 0;
      const within = pgCount > 0 ? (pgIdx + 1) / pgCount : 1;
      return Math.min(1, Math.max(0, (chIdx + within) / totalChapters));
    },
    [totalChapters]
  );

  const progress = computeProgress(
    chapterIndex,
    pageInfo.pageIndex,
    pageInfo.pageCount
  );

  const scheduleSave = useCallback(
    (chIdx: number, charOffset: number, prog: number) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        void api.updateReadingProgress(bookId, chIdx, charOffset, prog);
      }, 350);
    },
    [bookId]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handlePageChange = useCallback(
    (info: { pageIndex: number; pageCount: number; charOffset: number; pdfPage: number }) => {
      setPageInfo(info);
      const prog = computeProgress(chapterIndex, info.pageIndex, info.pageCount);
      scheduleSave(chapterIndex, info.charOffset, prog);
    },
    [chapterIndex, computeProgress, scheduleSave]
  );

  const goToChapter = useCallback(
    (idx: number, offset = 0) => {
      if (idx < 0 || idx >= totalChapters) return;
      setChapterIndex(idx);
      setInitialOffset(offset);
      setJumpRequest({ id: Date.now(), charOffset: offset });
    },
    [totalChapters]
  );

  const handleAddBookmark = async () => {
    const label = `${chapter?.title || `Cap. ${chapterIndex + 1}`} · Pág. ${pageInfo.pageIndex + 1}`;
    const bm = await api.addBookmark(bookId, chapterIndex, pageInfo.charOffset, label);
    updateCurrentChapterAnnotations((prev) => ({
      ...prev,
      bookmarks: [...prev.bookmarks, bm],
    }));
    await refreshAnnotations();
    showToast("Marcador guardado");
  };

  const handleCreateHighlight = async (color: string, note: string) => {
    if (!pendingSelection) return;
    const hl = await api.addHighlight(
      bookId,
      chapterIndex,
      pendingSelection.startOffset,
      pendingSelection.endOffset,
      pendingSelection.selectedText,
      color,
      note
    );
    updateCurrentChapterAnnotations((prev) => ({
      ...prev,
      highlights: [...prev.highlights, hl],
    }));
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();
    await refreshAnnotations();
    showToast("Subrayado guardado");
  };

  const handleUpdateHighlight = async (color: string, note: string) => {
    if (!editingHighlight) return;
    const updated = await api.updateHighlight(editingHighlight.id, color, note);
    updateCurrentChapterAnnotations((prev) => ({
      ...prev,
      highlights: prev.highlights.map((h) => (h.id === updated.id ? updated : h)),
    }));
    setEditingHighlight(null);
    await refreshAnnotations();
    showToast("Nota actualizada");
  };

  const handleDeleteHighlight = async (id: string) => {
    await api.deleteHighlight(id);
    updateCurrentChapterAnnotations((prev) => ({
      ...prev,
      highlights: prev.highlights.filter((h) => h.id !== id),
    }));
    if (editingHighlight?.id === id) setEditingHighlight(null);
    await refreshAnnotations();
  };

  const handleDeleteBookmark = async (id: string) => {
    await api.deleteBookmark(id);
    updateCurrentChapterAnnotations((prev) => ({
      ...prev,
      bookmarks: prev.bookmarks.filter((b) => b.id !== id),
    }));
    await refreshAnnotations();
  };

  const handleHighlightTap = useCallback(
    (hlId: string) => {
      const found =
        chapter?.highlights.find((h) => h.id === hlId) ??
        annotations.highlights.find((h) => h.id === hlId) ??
        null;
      if (found) {
        setPendingSelection(null);
        setEditingHighlight(found);
      }
    },
    [chapter, annotations.highlights]
  );

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <div className="flex flex-1 flex-col overflow-hidden safe-top safe-bottom pt-3 pb-7">
        {loading && !chapter ? (
          <div className="flex flex-1 items-center justify-center text-xs text-muted">
            Abriendo capítulo…
          </div>
        ) : error ? (
          <div className="flex flex-1 items-center justify-center px-6 text-center text-xs text-[var(--danger)]">
            {error}
          </div>
        ) : chapter ? (
          <ReaderViewport
            chapter={chapter}
            settings={settings}
            initialOffset={initialOffset}
            jumpRequest={jumpRequest}
            onToggleChrome={() => setChromeVisible((v) => !v)}
            onPrevChapter={() => goToChapter(chapterIndex - 1, 0)}
            onNextChapter={() => goToChapter(chapterIndex + 1, 0)}
            onPageChange={handlePageChange}
            onTextSelected={(sel) => {
              if (sel) {
                setEditingHighlight(null);
                setChromeVisible(false);
              }
              setPendingSelection(sel);
            }}
            onHighlightTap={handleHighlightTap}
          />
        ) : null}
      </div>

      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-accent px-4 py-1.5 text-xs font-medium">
          {toast}
        </div>
      )}

      {!pendingSelection && !editingHighlight && (
        <ReaderChrome
          visible={chromeVisible}
          bookTitle={detail?.book.title ?? ""}
          chapterTitle={chapter?.title ?? ""}
          chapterIndex={chapterIndex}
          totalChapters={totalChapters}
          pageIndex={pageInfo.pageIndex}
          pageCount={pageInfo.pageCount}
          progress={progress}
          isPdf={detail?.book.format === "pdf"}
          onBack={onClose}
          onAddBookmark={() => void handleAddBookmark()}
          onOpenSearch={() => {
            setChromeVisible(false);
            setSearchOpen(true);
          }}
          onOpenToc={() => {
            setChromeVisible(false);
            setTocOpen(true);
          }}
          onOpenAnnotations={() => {
            setChromeVisible(false);
            setAnnotationsOpen(true);
          }}
          onOpenAppearance={() => {
            setChromeVisible(false);
            setAppearanceOpen(true);
          }}
          onOpenOriginalPdf={() => {
            setChromeVisible(false);
            setOriginalPdfOpen(true);
          }}
          onSeekChapter={(idx) => goToChapter(idx, 0)}
        />
      )}

      {pendingSelection && (
        <SelectionPopover
          mode="create"
          selectedText={pendingSelection.selectedText}
          onSave={(color, note) => void handleCreateHighlight(color, note)}
          onClose={() => {
            setPendingSelection(null);
            window.getSelection()?.removeAllRanges();
          }}
        />
      )}

      {editingHighlight && (
        <SelectionPopover
          mode="edit"
          selectedText={editingHighlight.selectedText}
          initialColor={editingHighlight.color}
          initialNote={editingHighlight.note}
          onSave={(color, note) => void handleUpdateHighlight(color, note)}
          onDelete={() => void handleDeleteHighlight(editingHighlight.id)}
          onClose={() => setEditingHighlight(null)}
        />
      )}

      <TocSheet
        open={tocOpen}
        onClose={() => setTocOpen(false)}
        toc={detail?.toc ?? []}
        currentChapter={chapterIndex}
        onSelectChapter={(idx) => goToChapter(idx, 0)}
      />

      <SearchInBookSheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        bookId={bookId}
        onJump={(chIdx, off) => goToChapter(chIdx, off)}
      />

      <AnnotationsSheet
        open={annotationsOpen}
        onClose={() => setAnnotationsOpen(false)}
        bookmarks={annotations.bookmarks}
        highlights={annotations.highlights}
        onJump={(chIdx, off) => goToChapter(chIdx, off)}
        onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
        onDeleteHighlight={(id) => void handleDeleteHighlight(id)}
      />

      <AppearanceSheet
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        settings={settings}
        onChange={onUpdateSettings}
      />

      <OriginalPdfModal
        open={originalPdfOpen}
        bookId={bookId}
        initialPage={pageInfo.pdfPage}
        onClose={() => setOriginalPdfOpen(false)}
      />
    </div>
  );
}
