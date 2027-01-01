import { useCallback, useEffect, useRef, useState } from "react";
import { AppearanceSheet } from "../components/reader/AppearanceSheet";
import { ReaderChrome } from "../components/reader/ReaderChrome";
import { ReaderViewport } from "../components/reader/ReaderViewport";
import { TocSheet } from "../components/reader/TocSheet";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { useChapterCache } from "../hooks/useChapterCache";
import { api } from "../lib/ipc";
import type { BookDetail } from "../types/book";
import type { ReaderSettings } from "../types/settings";

interface ReaderPageProps {
  bookId: string;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

export function ReaderPage({
  bookId,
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
  const [pageInfo, setPageInfo] = useState({
    pageIndex: 0,
    pageCount: 1,
    charOffset: 0,
    pdfPage: 1,
  });
  const [jumpRequest, setJumpRequest] = useState<{ id: number; charOffset: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const totalChapters = detail?.book.totalChapters ?? 0;
  const { chapter, loading, error, loadChapter } = useChapterCache(
    bookId,
    totalChapters
  );

  // Back button closes chrome first, then exits back to Library
  useAndroidBack(
    () => {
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

  // Fetch book detail + TOC
  useEffect(() => {
    let active = true;
    api
      .getBookDetail(bookId)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        setChapterIndex(res.book.currentChapter);
        setInitialOffset(res.book.currentOffset);
      })
      .catch(() => {
        // Error surfaced below
      });
    return () => {
      active = false;
    };
  }, [bookId]);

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
          />
        ) : null}
      </div>

      <ReaderChrome
        visible={chromeVisible}
        bookTitle={detail?.book.title ?? ""}
        chapterTitle={chapter?.title ?? ""}
        chapterIndex={chapterIndex}
        totalChapters={totalChapters}
        pageIndex={pageInfo.pageIndex}
        pageCount={pageInfo.pageCount}
        progress={progress}
        onBack={onClose}
        onOpenToc={() => {
          setChromeVisible(false);
          setTocOpen(true);
        }}
        onOpenAppearance={() => {
          setChromeVisible(false);
          setAppearanceOpen(true);
        }}
        onSeekChapter={(idx) => goToChapter(idx, 0)}
      />

      <TocSheet
        open={tocOpen}
        onClose={() => setTocOpen(false)}
        toc={detail?.toc ?? []}
        currentChapter={chapterIndex}
        onSelectChapter={(idx) => goToChapter(idx, 0)}
      />

      <AppearanceSheet
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        settings={settings}
        onChange={onUpdateSettings}
      />
    </div>
  );
}
