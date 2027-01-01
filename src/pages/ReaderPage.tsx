import { useCallback, useEffect, useRef, useState } from "react";
import { AnnotationsSheet } from "../components/reader/AnnotationsSheet";
import { AppearanceSheet } from "../components/reader/AppearanceSheet";
import { DictionarySheet } from "../components/reader/DictionarySheet";
import { OriginalPdfModal } from "../components/reader/OriginalPdfModal";
import { ReaderChrome } from "../components/reader/ReaderChrome";
import { ReaderViewport } from "../components/reader/ReaderViewport";
import { SearchInBookSheet } from "../components/reader/SearchInBookSheet";
import { SelectionPopover, type SelectionAnchor } from "../components/reader/SelectionPopover";
import { TocSheet } from "../components/reader/TocSheet";
import { TtsPlayerBar } from "../components/reader/TtsPlayerBar";
import { BottomSheet } from "../components/layout/BottomSheet";
import { SelectField } from "../components/ui/SelectField";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { useChapterCache } from "../hooks/useChapterCache";
import { api } from "../lib/ipc";
import {
  collapsedIndexToSource,
  isSpeaking,
  listVoices,
  paragraphIndexAt,
  paragraphsFromDom,
  sortVoices,
  speakText,
  stopSpeaking,
  wordRangeAt,
  type TextParagraph,
} from "../lib/tts";
import type { BookAnnotations, Highlight } from "../types/annotation";
import type { BookDetail, DictionaryEntry } from "../types/book";
import type { AppSettings, ReaderSettings } from "../types/settings";

interface ReaderPageProps {
  bookId: string;
  initialJump?: { chapterIndex: number; charOffset: number } | null;
  settings: ReaderSettings;
  appSettings: AppSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onUpdateAppSettings: (patch: Partial<AppSettings>) => void;
  onReadingActivity?: (deltaMinutes: number, deltaPages: number) => void;
  onClose: () => void;
}

export function ReaderPage({
  bookId,
  initialJump,
  settings,
  appSettings,
  onUpdateSettings,
  onUpdateAppSettings,
  onReadingActivity,
  onClose,
}: ReaderPageProps) {
  const [detail, setDetail] = useState<BookDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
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
  const [selectionAnchor, setSelectionAnchor] = useState<SelectionAnchor | null>(null);
  const popoverHoldRef = useRef(false);
  const popoverHoldTimerRef = useRef<number | null>(null);
  const [editingHighlight, setEditingHighlight] = useState<Highlight | null>(null);
  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [dictionaryQuery, setDictionaryQuery] = useState("");
  const [dictionaryLoading, setDictionaryLoading] = useState(false);
  const [dictionaryEntry, setDictionaryEntry] = useState<DictionaryEntry | null>(null);
  const [dictionaryError, setDictionaryError] = useState<string | null>(null);
  const [ttsActive, setTtsActive] = useState(false);
  const [ttsPaused, setTtsPaused] = useState(false);
  const [ttsSettingsOpen, setTtsSettingsOpen] = useState(false);
  const [ttsLabel, setTtsLabel] = useState("Leyendo en voz alta");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const ttsParagraphsRef = useRef<TextParagraph[]>([]);
  const ttsIndexRef = useRef(0);
  const ttsActiveRef = useRef(false);
  const ttsPausedRef = useRef(false);
  const ttsResumeOffsetRef = useRef(0);
  const ttsBoundarySeenRef = useRef(false);
  const ttsFallbackTimerRef = useRef<number | null>(null);
  const [ttsRange, setTtsRange] = useState<{
    paragraphStart: number;
    paragraphEnd: number;
    wordStart: number;
    wordEnd: number;
  } | null>(null);
  const [pageInfo, setPageInfo] = useState({
    pageIndex: 0,
    pageCount: 1,
    charOffset: 0,
    pdfPage: 1,
  });
  const [jumpRequest, setJumpRequest] = useState<{ id: number; charOffset: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastTrackedPageRef = useRef<string | null>(null);
  const pendingSaveRef = useRef<{
    chapterIndex: number;
    charOffset: number;
    progress: number;
  } | null>(null);

  // Track active reading time every 30 seconds while reader is open
  useEffect(() => {
    if (!onReadingActivity) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        onReadingActivity(0.5, 0);
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [onReadingActivity]);

  const flushPendingProgress = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (pending) {
      pendingSaveRef.current = null;
      void api.updateReadingProgress(
        bookId,
        pending.chapterIndex,
        pending.charOffset,
        pending.progress
      );
    }
  }, [bookId]);

  const clearTtsFallback = useCallback(() => {
    if (ttsFallbackTimerRef.current !== null) {
      window.clearInterval(ttsFallbackTimerRef.current);
      ttsFallbackTimerRef.current = null;
    }
  }, []);

  const stopTts = useCallback(() => {
    stopSpeaking();
    clearTtsFallback();
    ttsActiveRef.current = false;
    ttsPausedRef.current = false;
    setTtsActive(false);
    setTtsPaused(false);
    setTtsSettingsOpen(false);
    setTtsRange(null);
  }, [clearTtsFallback]);

  const handleCloseReader = useCallback(() => {
    stopTts();
    flushPendingProgress();
    onClose();
  }, [flushPendingProgress, onClose, stopTts]);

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
      if (ttsSettingsOpen) {
        setTtsSettingsOpen(false);
        return true;
      }
      if (ttsActive) {
        stopTts();
        return true;
      }
      if (dictionaryOpen) {
        setDictionaryOpen(false);
        return true;
      }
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
      handleCloseReader();
      return true;
    },
    true,
    10
  );

  // Fetch book detail + TOC + annotations
  useEffect(() => {
    let active = true;
    setDetailError(null);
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
      .catch((e) => {
        if (!active) return;
        setDetailError(e instanceof Error ? e.message : String(e));
      });
    void refreshAnnotations();
    return () => {
      active = false;
    };
  }, [bookId, initialJump, reloadNonce, refreshAnnotations]);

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
      pendingSaveRef.current = { chapterIndex: chIdx, charOffset, progress: prog };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        flushPendingProgress();
      }, 350);
    },
    [flushPendingProgress]
  );

  useEffect(() => {
    return () => {
      flushPendingProgress();
    };
  }, [flushPendingProgress]);

  const handlePageChange = useCallback(
    (info: { pageIndex: number; pageCount: number; charOffset: number; pdfPage: number }) => {
      setPageInfo(info);
      const pageKey = `${chapterIndex}:${info.pageIndex}`;
      if (lastTrackedPageRef.current && lastTrackedPageRef.current !== pageKey) {
        onReadingActivity?.(0, 1);
      }
      lastTrackedPageRef.current = pageKey;
      const prog = computeProgress(chapterIndex, info.pageIndex, info.pageCount);
      scheduleSave(chapterIndex, info.charOffset, prog);
    },
    [chapterIndex, computeProgress, scheduleSave, onReadingActivity]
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

  useEffect(() => {
    const syncVoices = () => setVoices(listVoices());
    syncVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", syncVoices);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
  }, []);

  const speakOptions = useCallback(
    (onEnd?: () => void) => ({
      rate: appSettings.ttsRate,
      voiceUri: appSettings.ttsVoiceUri,
      lang: appSettings.ttsLang,
      onEnd,
    }),
    [appSettings.ttsLang, appSettings.ttsRate, appSettings.ttsVoiceUri]
  );

  const markSpokenWord = useCallback((paragraph: TextParagraph, absoluteStart: number, length: number) => {
    const wordStart = Math.max(paragraph.start, absoluteStart);
    const wordEnd = Math.min(paragraph.end, wordStart + Math.max(1, length));
    ttsResumeOffsetRef.current = wordStart;
    setTtsRange({
      paragraphStart: paragraph.start,
      paragraphEnd: paragraph.end,
      wordStart,
      wordEnd,
    });
  }, []);

  const speakFrom = useCallback(
    (index: number, fromOffset?: number) => {
      const paragraphs = ttsParagraphsRef.current;
      const paragraph = paragraphs[index];
      if (!paragraph || !chapter) {
        stopTts();
        return;
      }
      const sliceStart = Math.max(paragraph.start, fromOffset ?? paragraph.start);
      const slice = chapter.plainText.slice(sliceStart, paragraph.end);
      if (!slice.trim()) {
        speakFrom(index + 1);
        return;
      }
      clearTtsFallback();
      ttsIndexRef.current = index;
      ttsActiveRef.current = true;
      ttsPausedRef.current = false;
      ttsBoundarySeenRef.current = false;
      ttsResumeOffsetRef.current = sliceStart;
      setTtsActive(true);
      setTtsPaused(false);
      setTtsLabel(paragraph.text.replace(/\s+/g, " ").trim());
      markSpokenWord(paragraph, sliceStart, wordRangeAt(slice, 0).length);
      setJumpRequest({ id: Date.now(), charOffset: sliceStart });
      speakText(slice, {
        ...speakOptions(),
        onBoundary: (charIndex, charLength) => {
          if (!ttsActiveRef.current || ttsPausedRef.current) return;
          ttsBoundarySeenRef.current = true;
          const local = collapsedIndexToSource(slice, charIndex);
          const word = wordRangeAt(slice, local);
          markSpokenWord(
            paragraph,
            sliceStart + word.start,
            charLength > 0 ? charLength : word.length
          );
        },
        onEnd: () => {
          if (!ttsActiveRef.current || ttsPausedRef.current) return;
          speakFrom(ttsIndexRef.current + 1);
        },
      });
      const startedAt = Date.now();
      ttsFallbackTimerRef.current = window.setInterval(() => {
        if (!ttsActiveRef.current || ttsPausedRef.current || ttsBoundarySeenRef.current) return;
        const elapsed = Date.now() - startedAt;
        const chars = Math.floor((elapsed / 1000) * 13 * appSettings.ttsRate);
        const local = Math.min(slice.length - 1, Math.max(0, chars));
        const word = wordRangeAt(slice, local);
        markSpokenWord(paragraph, sliceStart + word.start, word.length);
      }, 160);
    },
    [appSettings.ttsRate, chapter, clearTtsFallback, markSpokenWord, speakOptions, stopTts]
  );

  const pauseTts = useCallback(() => {
    if (!ttsActiveRef.current) return;
    ttsPausedRef.current = true;
    setTtsPaused(true);
    clearTtsFallback();
    stopSpeaking();
  }, [clearTtsFallback]);

  const resumeTts = useCallback(() => {
    if (!ttsActiveRef.current) return;
    speakFrom(ttsIndexRef.current, ttsResumeOffsetRef.current);
  }, [speakFrom]);

  const speak = (text: string) => {
    ttsParagraphsRef.current = [
      { start: pageInfo.charOffset, end: pageInfo.charOffset + text.length, text },
    ];
    ttsIndexRef.current = 0;
    ttsActiveRef.current = true;
    ttsPausedRef.current = false;
    setTtsActive(true);
    setTtsPaused(false);
    setTtsLabel(text);
    speakText(text, {
      ...speakOptions(),
      onEnd: () => {
        if (!ttsPausedRef.current) stopTts();
      },
    });
  };

  const startPageReading = () => {
    if (!chapter) return;
    const root = document.querySelector(".reader-columns") as HTMLElement | null;
    const paragraphs = paragraphsFromDom(root, chapter.plainText);
    if (paragraphs.length === 0) return;
    ttsParagraphsRef.current = paragraphs;
    const index = paragraphIndexAt(paragraphs, pageInfo.charOffset);
    setChromeVisible(false);
    speakFrom(index, paragraphs[index]?.start);
  };

  const lookupWord = async (raw: string) => {
    const query = raw.trim().split(/\s+/)[0] ?? raw.trim();
    setDictionaryQuery(query);
    setDictionaryOpen(true);
    setDictionaryLoading(true);
    setDictionaryError(null);
    setDictionaryEntry(null);
    try {
      const lang = detail?.book.language || appSettings.dictionaryLanguage;
      const entry = await api.lookupDictionary(query, lang);
      setDictionaryEntry(entry);
    } catch (e) {
      setDictionaryError(e instanceof Error ? e.message : String(e));
    } finally {
      setDictionaryLoading(false);
    }
  };

  const searchWeb = async (text: string) => {
    const url = `https://www.google.com/search?q=${encodeURIComponent(text.trim())}`;
    try {
      await api.openExternalUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleAddBookmark = async (labelOverride?: string, offset?: number) => {
    const label =
      labelOverride ||
      `${chapter?.title || `Cap. ${chapterIndex + 1}`} · Pág. ${pageInfo.pageIndex + 1}`;
    const bm = await api.addBookmark(
      bookId,
      chapterIndex,
      offset ?? pageInfo.charOffset,
      label
    );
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
        const mark = document.querySelector(`mark[data-highlight-id="${hlId}"]`);
        const rect = mark?.getBoundingClientRect();
        setSelectionAnchor(
          rect ? { top: rect.top, bottom: rect.bottom } : null
        );
        setPendingSelection(null);
        setEditingHighlight(found);
      }
    },
    [chapter, annotations.highlights]
  );

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <div className="flex flex-1 flex-col overflow-hidden safe-top safe-bottom pt-3 pb-7">
        {detailError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-xs text-[var(--danger)]">{detailError}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="btn-primary rounded-full px-4 py-2 text-xs font-semibold"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={handleCloseReader}
                className="btn-soft rounded-full px-4 py-2 text-xs font-semibold"
              >
                Volver
              </button>
            </div>
          </div>
        ) : (loading && !chapter) || !detail ? (
          <div className="flex flex-1 items-center justify-center text-xs text-muted">
            Abriendo libro…
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-xs text-[var(--danger)]">{error}</p>
            <button
              type="button"
              onClick={handleCloseReader}
              className="btn-soft rounded-full px-4 py-2 text-xs font-semibold"
            >
              Volver a biblioteca
            </button>
          </div>
        ) : chapter ? (
          <ReaderViewport
            chapter={chapter}
            settings={settings}
            initialOffset={initialOffset}
            jumpRequest={jumpRequest}
            onToggleChrome={() => setChromeVisible((v) => !v)}
            onPrevChapter={() => goToChapter(chapterIndex - 1, -1)}
            onNextChapter={() => goToChapter(chapterIndex + 1, 0)}
            onPageChange={handlePageChange}
            onTextSelected={(sel) => {
              if (sel) {
                const selection = window.getSelection();
                const rect =
                  selection && selection.rangeCount > 0
                    ? selection.getRangeAt(0).getBoundingClientRect()
                    : null;
                setSelectionAnchor(
                  rect && (rect.width > 0 || rect.height > 0)
                    ? { top: rect.top, bottom: rect.bottom }
                    : null
                );
                setEditingHighlight(null);
                setChromeVisible(false);
                setPendingSelection(sel);
                return;
              }
              const active = document.activeElement;
              if (
                popoverHoldRef.current ||
                (active instanceof HTMLElement &&
                  (active.tagName === "TEXTAREA" || active.tagName === "INPUT"))
              ) {
                return;
              }
              setPendingSelection(null);
              setSelectionAnchor(null);
            }}
            selectionOpen={Boolean(pendingSelection || editingHighlight)}
            onDismissSelection={() => {
              setPendingSelection(null);
              setEditingHighlight(null);
              setSelectionAnchor(null);
            }}
            onHighlightTap={handleHighlightTap}
            ttsRange={ttsRange}
            bottomInsetPx={ttsActive && !pendingSelection && !editingHighlight ? 156 : 0}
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
          onBack={handleCloseReader}
          onAddBookmark={() => void handleAddBookmark()}
          onStartTts={startPageReading}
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
          anchor={selectionAnchor}
          onSave={(color, note) => void handleCreateHighlight(color, note)}
          onLookup={() => void lookupWord(pendingSelection.selectedText)}
          onSpeak={() => speak(pendingSelection.selectedText)}
          onSearchWeb={() => void searchWeb(pendingSelection.selectedText)}
          onAddBookmark={() =>
            void handleAddBookmark(
              pendingSelection.selectedText.slice(0, 80),
              pendingSelection.startOffset
            )
          }
          onInteractStart={() => {
            popoverHoldRef.current = true;
            if (popoverHoldTimerRef.current !== null) {
              window.clearTimeout(popoverHoldTimerRef.current);
              popoverHoldTimerRef.current = null;
            }
          }}
          onInteractEnd={() => {
            if (popoverHoldTimerRef.current !== null) {
              window.clearTimeout(popoverHoldTimerRef.current);
            }
            popoverHoldTimerRef.current = window.setTimeout(() => {
              popoverHoldRef.current = false;
              popoverHoldTimerRef.current = null;
            }, 280);
          }}
          onClose={() => {
            setPendingSelection(null);
            setSelectionAnchor(null);
            window.getSelection()?.removeAllRanges();
          }}
        />
      )}

      {editingHighlight && (
        <SelectionPopover
          mode="edit"
          selectedText={editingHighlight.selectedText}
          anchor={selectionAnchor}
          initialColor={editingHighlight.color}
          initialNote={editingHighlight.note}
          onSave={(color, note) => void handleUpdateHighlight(color, note)}
          onDelete={() => void handleDeleteHighlight(editingHighlight.id)}
          onLookup={() => void lookupWord(editingHighlight.selectedText)}
          onSpeak={() => speak(editingHighlight.selectedText)}
          onSearchWeb={() => void searchWeb(editingHighlight.selectedText)}
          onAddBookmark={() =>
            void handleAddBookmark(
              editingHighlight.selectedText.slice(0, 80),
              editingHighlight.startOffset
            )
          }
          onInteractStart={() => {
            popoverHoldRef.current = true;
            if (popoverHoldTimerRef.current !== null) {
              window.clearTimeout(popoverHoldTimerRef.current);
              popoverHoldTimerRef.current = null;
            }
          }}
          onInteractEnd={() => {
            if (popoverHoldTimerRef.current !== null) {
              window.clearTimeout(popoverHoldTimerRef.current);
            }
            popoverHoldTimerRef.current = window.setTimeout(() => {
              popoverHoldRef.current = false;
              popoverHoldTimerRef.current = null;
            }, 280);
          }}
          onClose={() => {
            setEditingHighlight(null);
            setSelectionAnchor(null);
          }}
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

      <DictionarySheet
        open={dictionaryOpen}
        query={dictionaryQuery}
        loading={dictionaryLoading}
        entry={dictionaryEntry}
        error={dictionaryError}
        onClose={() => setDictionaryOpen(false)}
        onSpeak={() => speak(dictionaryEntry?.word || dictionaryQuery)}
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

      {ttsActive && !pendingSelection && !editingHighlight && (
        <TtsPlayerBar
          paused={ttsPaused}
          label={ttsLabel}
          onPrev={() => speakFrom(Math.max(0, ttsIndexRef.current - 1))}
          onNext={() => speakFrom(ttsIndexRef.current + 1)}
          onTogglePause={() => {
            if (ttsPaused || !isSpeaking()) resumeTts();
            else pauseTts();
          }}
          onOpenSettings={() => {
            pauseTts();
            setTtsSettingsOpen(true);
          }}
          onStop={stopTts}
        />
      )}

      <BottomSheet
        open={ttsSettingsOpen}
        onClose={() => setTtsSettingsOpen(false)}
        title="Voz de lectura"
      >
        <div className="space-y-3 pb-2">
          <label className="block space-y-1">
            <span className="text-xs text-muted">Velocidad {appSettings.ttsRate.toFixed(1)}x</span>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={appSettings.ttsRate}
              onChange={(e) => onUpdateAppSettings({ ttsRate: Number(e.target.value) })}
              className="tomo-range w-full"
            />
          </label>
          <SelectField
            label="Voz"
            value={appSettings.ttsVoiceUri}
            onChange={(ttsVoiceUri) => onUpdateAppSettings({ ttsVoiceUri })}
            options={[
              { value: "", label: "La más natural disponible" },
              ...sortVoices(voices, appSettings.ttsLang).map((voice) => ({
                value: voice.voiceURI,
                label: voice.name,
                hint: voice.lang,
              })),
            ]}
          />
          <button
            type="button"
            onClick={() =>
              speakText("Hola, así suena Tomo al leer en voz alta.", speakOptions())
            }
            className="btn-soft w-full rounded-2xl py-3 text-sm font-semibold"
          >
            Escuchar prueba
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
