import { Download, Loader2, Play, Trash2 } from "lucide-react";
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
import { UpdateBanner } from "../components/update/UpdateBanner";
import { SelectField } from "../components/ui/SelectField";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { useChapterCache } from "../hooks/useChapterCache";
import { api, events, resolveLocalAssetUrl } from "../lib/ipc";
import {
  computeGlobalPagination,
  seekTargetForGlobalPage,
  VIRTUAL_CHARS_PER_PAGE,
} from "../lib/paginator";
import {
  buildOfflineVoiceSelectOptions,
  buildOnlineVoiceSelectOptions,
  getOfflineVoiceSelectValue,
  getOnlineVoiceSelectValue,
  getSelectedOnlineCloudVoiceId,
  isSpeaking,
  listVoices,
  paragraphIndexAt,
  paragraphsFromDom,
  parseOfflineVoiceSelectChange,
  parseOnlineVoiceSelectChange,
  speakText,
  stopSpeaking,
  type TextParagraph,
} from "../lib/tts";
import type { BookAnnotations, Highlight } from "../types/annotation";
import type {
  BookDetail,
  ChapterAudioInfo,
  ChapterAudioProgressEvent,
  DictionaryEntry,
  OnlineTtsVoice,
} from "../types/book";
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
  updateBannerVersion?: string | null;
  onOpenUpdate?: () => void;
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
  updateBannerVersion,
  onOpenUpdate,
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
  const [onlineVoices, setOnlineVoices] = useState<OnlineTtsVoice[]>([]);
  const [chapterAudio, setChapterAudio] = useState<ChapterAudioInfo | null>(null);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [audioGenProgress, setAudioGenProgress] = useState<ChapterAudioProgressEvent | null>(null);
  const [playingSavedAudio, setPlayingSavedAudio] = useState(false);
  const savedAudioRef = useRef<HTMLAudioElement | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const ttsParagraphsRef = useRef<TextParagraph[]>([]);
  const ttsIndexRef = useRef(0);
  const ttsActiveRef = useRef(false);
  const ttsPausedRef = useRef(false);
  const [ttsRange, setTtsRange] = useState<{ start: number; end: number } | null>(null);
  const [pageInfo, setPageInfo] = useState({
    chapterIndex: 0,
    pageIndex: 0,
    pageCount: 1,
    charOffset: 0,
    pdfPage: 1,
  });
  const [measuredChapterPages, setMeasuredChapterPages] = useState<Record<number, number>>({});
  const [charsPerPage, setCharsPerPage] = useState(VIRTUAL_CHARS_PER_PAGE);
  const measuredPagesRef = useRef<Record<number, number>>({});
  measuredPagesRef.current = measuredChapterPages;
  const charsPerPageRef = useRef(VIRTUAL_CHARS_PER_PAGE);
  charsPerPageRef.current = charsPerPage;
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

  const stopSavedAudio = useCallback(() => {
    const el = savedAudioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
        el.src = "";
      } catch {
        // Ignore teardown errors
      }
      savedAudioRef.current = null;
    }
    setPlayingSavedAudio(false);
  }, []);

  const stopTts = useCallback(() => {
    stopSpeaking();
    stopSavedAudio();
    ttsActiveRef.current = false;
    ttsPausedRef.current = false;
    setTtsActive(false);
    setTtsPaused(false);
    setTtsSettingsOpen(false);
    setTtsRange(null);
  }, [stopSavedAudio]);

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

  // Reset cached per-chapter page counts whenever typography or book changes
  useEffect(() => {
    setMeasuredChapterPages({});
  }, [
    bookId,
    settings.fontSizePx,
    settings.fontFamily,
    settings.lineHeight,
    settings.marginHorizontalPx,
  ]);

  const effectivePageIndex =
    pageInfo.chapterIndex === chapterIndex ? pageInfo.pageIndex : 0;
  const effectivePageCount =
    pageInfo.chapterIndex === chapterIndex
      ? pageInfo.pageCount
      : measuredChapterPages[chapterIndex] ?? 1;

  const globalPagination = computeGlobalPagination(
    detail?.toc ?? [],
    chapterIndex,
    effectivePageIndex,
    effectivePageCount,
    measuredChapterPages,
    charsPerPage
  );

  const progress = globalPagination.progress;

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
    (info: {
      chapterIndex: number;
      pageIndex: number;
      pageCount: number;
      charOffset: number;
      pdfPage: number;
      charsPerPage: number;
    }) => {
      if (info.chapterIndex !== chapterIndex) return;
      setPageInfo({
        chapterIndex: info.chapterIndex,
        pageIndex: info.pageIndex,
        pageCount: info.pageCount,
        charOffset: info.charOffset,
        pdfPage: info.pdfPage,
      });
      const layoutChanged =
        info.charsPerPage > 0 &&
        Math.abs(info.charsPerPage - charsPerPageRef.current) >
          Math.max(25, charsPerPageRef.current * 0.05);
      if (info.charsPerPage > 0) {
        setCharsPerPage(info.charsPerPage);
      }
      const baseMeasured = layoutChanged ? {} : measuredPagesRef.current;
      const nextMeasured =
        baseMeasured[info.chapterIndex] === info.pageCount
          ? baseMeasured
          : { ...baseMeasured, [info.chapterIndex]: info.pageCount };
      if (nextMeasured !== measuredPagesRef.current) {
        setMeasuredChapterPages(nextMeasured);
      }
      const pageKey = `${info.chapterIndex}:${info.pageIndex}`;
      if (lastTrackedPageRef.current && lastTrackedPageRef.current !== pageKey) {
        onReadingActivity?.(0, 1);
      }
      lastTrackedPageRef.current = pageKey;
      const { progress: prog } = computeGlobalPagination(
        detail?.toc ?? [],
        info.chapterIndex,
        info.pageIndex,
        info.pageCount,
        nextMeasured,
        info.charsPerPage || charsPerPageRef.current
      );
      scheduleSave(info.chapterIndex, info.charOffset, prog);
    },
    [chapterIndex, detail?.toc, scheduleSave, onReadingActivity]
  );

  const goToChapter = useCallback(
    (idx: number, offset = 0) => {
      if (idx < 0 || idx >= totalChapters) return;
      const knownCount = measuredPagesRef.current[idx] ?? 1;
      setPageInfo({
        chapterIndex: idx,
        pageIndex: offset < 0 ? Math.max(0, knownCount - 1) : 0,
        pageCount: knownCount,
        charOffset: Math.max(0, offset),
        pdfPage: 1,
      });
      setChapterIndex(idx);
      setInitialOffset(offset);
      setJumpRequest({ id: Date.now(), charOffset: offset });
    },
    [totalChapters]
  );

  const refreshOnlineVoices = useCallback(async () => {
    try {
      setOnlineVoices(await api.listOnlineTtsVoices());
    } catch {
      setOnlineVoices([]);
    }
  }, []);

  const refreshChapterAudio = useCallback(async () => {
    try {
      setChapterAudio(await api.getChapterAudioStatus(bookId, chapterIndex));
    } catch {
      setChapterAudio(null);
    }
  }, [bookId, chapterIndex]);

  useEffect(() => {
    const syncVoices = () => setVoices(listVoices());
    syncVoices();
    void refreshOnlineVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", syncVoices);
    let unlisten: (() => void) | null = null;
    void events
      .onChapterAudioProgress((ev) => {
        if (ev.bookId === bookId && ev.chapterIndex === chapterIndex) {
          setAudioGenProgress(ev);
          if (ev.stage === "ready" || ev.stage === "error") {
            setGeneratingAudio(false);
            void refreshChapterAudio();
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
      unlisten?.();
    };
  }, [bookId, chapterIndex, refreshChapterAudio, refreshOnlineVoices]);

  useEffect(() => {
    void refreshChapterAudio();
    setAudioGenProgress(null);
  }, [refreshChapterAudio]);

  useEffect(() => {
    if (ttsSettingsOpen) {
      void refreshOnlineVoices();
      void refreshChapterAudio();
    }
  }, [ttsSettingsOpen, refreshOnlineVoices, refreshChapterAudio]);

  const speakOptions = useCallback(
    (onEnd?: () => void, onError?: (msg: string) => void, prefetchNextText?: string) => ({
      rate: appSettings.ttsRate,
      voiceUri: appSettings.ttsVoiceUri,
      lang: appSettings.ttsLang,
      onlineVoiceSelection: appSettings.ttsOnlineVoiceId,
      offlineVoice: null,
      installedOfflineVoices: [],
      prefetchNextText,
      onEnd,
      onError,
    }),
    [
      appSettings.ttsLang,
      appSettings.ttsOnlineVoiceId,
      appSettings.ttsRate,
      appSettings.ttsVoiceUri,
    ]
  );

  const playSavedChapterAudio = useCallback(
    (info: ChapterAudioInfo) => {
      stopSpeaking();
      stopSavedAudio();
      const src = resolveLocalAssetUrl(info.filePath);
      if (!src) {
        showToast("No se encontró el archivo de audio guardado.");
        return;
      }
      const audio = new Audio(src);
      savedAudioRef.current = audio;
      ttsActiveRef.current = true;
      ttsPausedRef.current = false;
      setPlayingSavedAudio(true);
      setTtsActive(true);
      setTtsPaused(false);
      setTtsSettingsOpen(false);
      setChromeVisible(false);
      setTtsRange(null);
      setTtsLabel(
        `${chapter?.title || `Capítulo ${chapterIndex + 1}`} · Audio offline`
      );
      audio.onended = () => {
        stopTts();
      };
      audio.onerror = () => {
        showToast("No se pudo reproducir el audio guardado.");
        stopTts();
      };
      void audio.play().catch((err) => {
        showToast(err instanceof Error ? err.message : "Error al reproducir audio");
        stopTts();
      });
    },
    [chapter?.title, chapterIndex, showToast, stopSavedAudio, stopTts]
  );

  const handleGenerateChapterAudio = useCallback(async () => {
    if (generatingAudio) return;
    const voiceId = getSelectedOnlineCloudVoiceId(
      appSettings.ttsOnlineVoiceId,
      onlineVoices
    );
    setGeneratingAudio(true);
    setAudioGenProgress(null);
    try {
      const info = await api.generateChapterAudio(
        bookId,
        chapterIndex,
        voiceId,
        appSettings.ttsRate
      );
      setChapterAudio(info);
      showToast("Audio del capítulo guardado para escuchar sin conexión");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setGeneratingAudio(false);
    }
  }, [
    appSettings.ttsOnlineVoiceId,
    appSettings.ttsRate,
    bookId,
    chapterIndex,
    generatingAudio,
    onlineVoices,
    showToast,
  ]);

  const handleDeleteChapterAudio = useCallback(async () => {
    stopSavedAudio();
    try {
      await api.deleteChapterAudio(bookId, chapterIndex);
      setChapterAudio(null);
      showToast("Audio del capítulo eliminado");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  }, [bookId, chapterIndex, showToast, stopSavedAudio]);

  const speakFrom = useCallback(
    (index: number) => {
      const paragraphs = ttsParagraphsRef.current;
      const paragraph = paragraphs[index];
      if (!paragraph || !chapter) {
        stopTts();
        return;
      }
      const text = paragraph.text.replace(/\s+/g, " ").trim();
      if (!text) {
        speakFrom(index + 1);
        return;
      }
      const nextParagraph = paragraphs[index + 1]?.text;
      ttsIndexRef.current = index;
      ttsActiveRef.current = true;
      ttsPausedRef.current = false;
      setTtsActive(true);
      setTtsPaused(false);
      setTtsLabel(text);
      setTtsRange({ start: paragraph.start, end: paragraph.end });
      setJumpRequest({ id: Date.now(), charOffset: paragraph.start });
      speakText(
        text,
        speakOptions(
          () => {
            if (!ttsActiveRef.current || ttsPausedRef.current) return;
            speakFrom(ttsIndexRef.current + 1);
          },
          (msg) => {
            if (!ttsActiveRef.current) return;
            showToast(msg);
            stopTts();
          },
          nextParagraph
        )
      );
    },
    [chapter, showToast, speakOptions, stopTts]
  );

  const pauseTts = useCallback(() => {
    if (!ttsActiveRef.current) return;
    ttsPausedRef.current = true;
    setTtsPaused(true);
    if (playingSavedAudio && savedAudioRef.current) {
      savedAudioRef.current.pause();
      return;
    }
    stopSpeaking();
  }, [playingSavedAudio]);

  const resumeTts = useCallback(() => {
    if (!ttsActiveRef.current) return;
    if (playingSavedAudio && savedAudioRef.current) {
      ttsPausedRef.current = false;
      setTtsPaused(false);
      void savedAudioRef.current.play();
      return;
    }
    speakFrom(ttsIndexRef.current);
  }, [playingSavedAudio, speakFrom]);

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
    setTtsRange(null);
    speakText(
      text,
      speakOptions(
        () => {
          if (!ttsPausedRef.current) stopTts();
        },
        (msg) => {
          showToast(msg);
          stopTts();
        }
      )
    );
  };

  const startPageReading = () => {
    if (!chapter) return;
    // If offline and this chapter has saved MP3 audio, play it directly
    if (chapterAudio && typeof navigator !== "undefined" && !navigator.onLine) {
      playSavedChapterAudio(chapterAudio);
      return;
    }
    stopSavedAudio();
    const root = document.querySelector(".reader-columns") as HTMLElement | null;
    const paragraphs = paragraphsFromDom(root, chapter.plainText);
    if (paragraphs.length === 0) return;
    ttsParagraphsRef.current = paragraphs;
    const index = paragraphIndexAt(paragraphs, pageInfo.charOffset);
    setChromeVisible(false);
    speakFrom(index);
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
      `${chapter?.title || `Cap. ${chapterIndex + 1}`} · Pág. ${globalPagination.globalPage}`;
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

      {updateBannerVersion && onOpenUpdate && (
        <UpdateBanner version={updateBannerVersion} onOpen={onOpenUpdate} />
      )}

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
          globalPage={globalPagination.globalPage}
          totalPages={globalPagination.totalPages}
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
          onSeekPage={(targetPage) => {
            const target = seekTargetForGlobalPage(
              detail?.toc ?? [],
              targetPage,
              globalPagination.totalPages,
              measuredChapterPages,
              charsPerPage
            );
            goToChapter(target.chapterIndex, target.charOffset);
          }}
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
          onPrev={() => {
            if (playingSavedAudio && savedAudioRef.current) {
              savedAudioRef.current.currentTime = Math.max(
                0,
                savedAudioRef.current.currentTime - 15
              );
              return;
            }
            speakFrom(Math.max(0, ttsIndexRef.current - 1));
          }}
          onNext={() => {
            if (playingSavedAudio && savedAudioRef.current) {
              const dur = savedAudioRef.current.duration || Infinity;
              savedAudioRef.current.currentTime = Math.min(
                dur,
                savedAudioRef.current.currentTime + 15
              );
              return;
            }
            speakFrom(ttsIndexRef.current + 1);
          }}
          onTogglePause={() => {
            if (playingSavedAudio) {
              if (ttsPaused) resumeTts();
              else pauseTts();
              return;
            }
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
            label="Voz con internet"
            value={getOnlineVoiceSelectValue(
              appSettings.ttsOnlineVoiceId,
              onlineVoices,
              []
            )}
            onChange={(val) =>
              onUpdateAppSettings(
                parseOnlineVoiceSelectChange(val, onlineVoices, [])
              )
            }
            options={buildOnlineVoiceSelectOptions(
              onlineVoices,
              [],
              voices,
              appSettings.ttsLang
            )}
          />
          <SelectField
            label="Voz sin internet"
            value={getOfflineVoiceSelectValue(null, appSettings.ttsVoiceUri)}
            onChange={(val) =>
              onUpdateAppSettings(parseOfflineVoiceSelectChange(val, []))
            }
            options={buildOfflineVoiceSelectOptions(
              [],
              voices,
              appSettings.ttsLang
            )}
          />

          {/* Offline chapter MP3 generator & cache */}
          <div className="rounded-2xl border border-line bg-surface p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-fg">
                  Audio guardado de este capítulo
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  {chapterAudio
                    ? `${(chapterAudio.sizeBytes / (1024 * 1024)).toFixed(1)} MB · ${chapterAudio.voiceLabel}`
                    : "Genera el MP3 con tu voz en la nube para escucharlo sin conexión."}
                </p>
              </div>
              {chapterAudio && (
                <button
                  type="button"
                  onClick={() => void handleDeleteChapterAudio()}
                  className="btn-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--danger)]"
                  aria-label="Eliminar audio del capítulo"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            {generatingAudio && audioGenProgress && audioGenProgress.totalChunks > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Generando audio…</span>
                  <span className="tabular-nums">
                    {Math.round(
                      (audioGenProgress.currentChunk / audioGenProgress.totalChunks) * 100
                    )}
                    % ({audioGenProgress.currentChunk}/{audioGenProgress.totalChunks})
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-app">
                  <div
                    className="h-full rounded-full bg-brand transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (audioGenProgress.currentChunk / audioGenProgress.totalChunks) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {chapterAudio && (
                <button
                  type="button"
                  onClick={() => playSavedChapterAudio(chapterAudio)}
                  className="btn-primary flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Escuchar guardado</span>
                </button>
              )}
              <button
                type="button"
                disabled={generatingAudio}
                onClick={() => void handleGenerateChapterAudio()}
                className={`${
                  chapterAudio ? "btn-soft" : "btn-primary"
                } flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold disabled:opacity-60`}
              >
                {generatingAudio ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Generando…</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>{chapterAudio ? "Regenerar" : "Guardar audio"}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                speakText(
                  "Hola, así suena tu voz con internet en Tomo.",
                  speakOptions(undefined, (msg) => showToast(msg))
                );
              }}
              className="btn-soft flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>Probar con internet</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                speakText("Hola, así suena tu voz sin internet en Tomo.", {
                  ...speakOptions(undefined, (msg) => showToast(msg)),
                  onlineVoiceSelection: `system:${appSettings.ttsVoiceUri || ""}`,
                });
              }}
              className="btn-soft flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>Probar sin internet</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
