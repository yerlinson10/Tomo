import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { triggerEinkRefresh } from "../../lib/eink";
import { applyHighlights, applyTtsMarks } from "../../lib/highlighter";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import {
  getSelectionOffsets,
  getVisibleCharOffset,
  getVisiblePdfPage,
} from "../../lib/offsets";
import {
  estimateCharsPerPage,
  findPageForCharOffset,
  measurePageWidth,
  measureRealPageCount,
} from "../../lib/paginator";
import type { ChapterContent } from "../../types/book";
import type { ReaderSettings } from "../../types/settings";

interface ReaderViewportProps {
  chapter: ChapterContent;
  settings: ReaderSettings;
  initialOffset: number;
  jumpRequest: { id: number; charOffset: number } | null;
  onToggleChrome: () => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onPageChange: (info: {
    chapterIndex: number;
    pageIndex: number;
    pageCount: number;
    charOffset: number;
    pdfPage: number;
    charsPerPage: number;
  }) => void;
  onTextSelected: (
    selection: { startOffset: number; endOffset: number; selectedText: string } | null
  ) => void;
  onHighlightTap: (highlightId: string) => void;
  onDismissSelection?: () => void;
  selectionOpen?: boolean;
  bottomInsetPx?: number;
  ttsRange?: { start: number; end: number } | null;
}

function rewriteAssetImages(html: string): string {
  return html.replace(
    /(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi,
    (_m, pre, src, post) => {
      const resolved = resolveLocalAssetUrl(src) ?? src;
      return `${pre}${resolved}${post}`;
    }
  );
}

/**
 * Paginated multi-column reader using a GPU-safe translated track instead of
 * native horizontal scroll-snap over CSS multi-column, which prevents Chromium
 * and WebView2 from blanking out columns when navigating back and forth.
 */
export function ReaderViewport({
  chapter,
  settings,
  initialOffset,
  jumpRequest,
  onToggleChrome,
  onPrevChapter,
  onNextChapter,
  onPageChange,
  onTextSelected,
  onHighlightTap,
  onDismissSelection,
  selectionOpen = false,
  bottomInsetPx = 0,
  ttsRange = null,
}: ReaderViewportProps) {
  const onTextSelectedRef = useRef(onTextSelected);
  onTextSelectedRef.current = onTextSelected;
  const onDismissSelectionRef = useRef(onDismissSelection);
  onDismissSelectionRef.current = onDismissSelection;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [pageWidth, setPageWidth] = useState(360);
  const [pageCount, setPageCount] = useState(1);
  const [pageIndex, setPageIndex] = useState(0);
  const [dragDx, setDragDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [instantSnap, setInstantSnap] = useState(true);
  const [einkGhosting, setEinkGhosting] = useState(false);
  const isEink = settings.theme === "eink";
  const einkTurnCountRef = useRef(0);
  const einkGhostTimerRef = useRef<number | null>(null);
  const einkGhostRafRef = useRef<number | null>(null);
  const prevChapterKeyRef = useRef(`${chapter.bookId}:${chapter.chapterIndex}`);

  const playEinkTextSettle = useCallback(() => {
    if (einkGhostTimerRef.current !== null) {
      window.clearTimeout(einkGhostTimerRef.current);
      einkGhostTimerRef.current = null;
    }
    if (einkGhostRafRef.current !== null) {
      cancelAnimationFrame(einkGhostRafRef.current);
      einkGhostRafRef.current = null;
    }
    // Reinicia la animación CSS limpiamente incluso en pasos rápidos de página
    setEinkGhosting(false);
    einkGhostRafRef.current = requestAnimationFrame(() => {
      einkGhostRafRef.current = null;
      setEinkGhosting(true);
      einkGhostTimerRef.current = window.setTimeout(() => {
        setEinkGhosting(false);
        einkGhostTimerRef.current = null;
      }, 310);
    });
  }, []);

  const anchorOffsetRef = useRef(initialOffset);
  const pageIndexRef = useRef(0);
  const pageCountRef = useRef(1);
  const chapterIndexRef = useRef(chapter.chapterIndex);
  chapterIndexRef.current = chapter.chapterIndex;
  const pageReportTimerRef = useRef<number | null>(null);
  const pointerRef = useRef<{
    x: number;
    y: number;
    time: number;
    horizontal: boolean;
  } | null>(null);

  pageIndexRef.current = pageIndex;
  pageCountRef.current = pageCount;

  const renderedHtml = useMemo(
    () =>
      `${rewriteAssetImages(chapter.contentHtml)}<span data-reader-end="1" style="display:inline-block;width:1px;height:1px;"></span>`,
    [chapter.contentHtml]
  );

  const fontStack =
    settings.fontFamily === "serif"
      ? '"Source Serif 4", Georgia, "Times New Roman", serif'
      : settings.fontFamily === "mono"
      ? 'ui-monospace, "SF Mono", Menlo, monospace'
      : 'system-ui, -apple-system, "Roboto", "Segoe UI", sans-serif';

  // Report visible page/offset after pageIndex settles
  const reportCurrentState = useCallback(
    (idx: number, total: number, reportedChapterIndex = chapterIndexRef.current) => {
      const vp = viewportRef.current;
      const content = contentRef.current;
      if (!vp || !content) return;
      const off = getVisibleCharOffset(vp, content);
      const pdfPage = getVisiblePdfPage(vp, content);
      const charsPerPage = estimateCharsPerPage(vp.clientWidth, vp.clientHeight, settings);
      anchorOffsetRef.current = off;
      onPageChange({
        chapterIndex: reportedChapterIndex,
        pageIndex: idx,
        pageCount: total,
        charOffset: off,
        pdfPage,
        charsPerPage,
      });
    },
    [onPageChange, settings]
  );

  // Sync initial anchor when switching chapters and cancel any pending page timer
  useLayoutEffect(() => {
    if (pageReportTimerRef.current !== null) {
      window.clearTimeout(pageReportTimerRef.current);
      pageReportTimerRef.current = null;
    }
    const chapterKey = `${chapter.bookId}:${chapter.chapterIndex}`;
    if (prevChapterKeyRef.current !== chapterKey) {
      prevChapterKeyRef.current = chapterKey;
      einkTurnCountRef.current = 0;
      if (isEink) {
        triggerEinkRefresh("full");
        playEinkTextSettle();
      }
    }
    anchorOffsetRef.current = initialOffset;
    setInstantSnap(true);
    if (initialOffset >= 0) {
      setPageIndex(0);
    }
  }, [chapter.bookId, chapter.chapterIndex, initialOffset, isEink, playEinkTextSettle]);

  useEffect(() => {
    return () => {
      if (einkGhostTimerRef.current !== null) {
        window.clearTimeout(einkGhostTimerRef.current);
      }
      if (einkGhostRafRef.current !== null) {
        cancelAnimationFrame(einkGhostRafRef.current);
      }
    };
  }, []);

  // Inject highlight marks non-destructively
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    applyHighlights(content, chapter.highlights);
    applyTtsMarks(content, ttsRange);
  }, [chapter.bookId, chapter.chapterIndex, chapter.highlights, renderedHtml, ttsRange]);

  // Listen to text selection with debounce
  useEffect(() => {
    let timer: number | null = null;
    const handleSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          (active.tagName === "TEXTAREA" || active.tagName === "INPUT")
        ) {
          return;
        }
        const content = contentRef.current;
        if (!content) return;
        onTextSelectedRef.current(getSelectionOffsets(content));
      }, 150);
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  // Measure columns & restore exact page for current charOffset on chapter/settings/resize change
  useLayoutEffect(() => {
    const vp = viewportRef.current;
    const content = contentRef.current;
    if (!vp || !content) return;

    const recalc = () => {
      const pw = measurePageWidth(vp);
      const activeChapterIdx = chapter.chapterIndex;
      setPageWidth(pw);
      setInstantSnap(true);
      requestAnimationFrame(() => {
        if (!contentRef.current || chapterIndexRef.current !== activeChapterIdx) return;
        const total = measureRealPageCount(contentRef.current, pw);
        const targetIdx =
          anchorOffsetRef.current < 0
            ? Math.max(0, total - 1)
            : findPageForCharOffset(
                contentRef.current,
                anchorOffsetRef.current,
                pw,
                total
              );
        setPageCount(total);
        setPageIndex(targetIdx);
        requestAnimationFrame(() => {
          if (chapterIndexRef.current !== activeChapterIdx) return;
          setInstantSnap(false);
          reportCurrentState(targetIdx, total, activeChapterIdx);
        });
      });
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(vp);

    // Recalculate column count when chapter images finish loading so page counts
    // and image placement never shift or clip mid-read
    const imgs = Array.from(content.querySelectorAll("img"));
    const onImgSettled = () => recalc();
    for (const img of imgs) {
      if (!img.complete) {
        img.addEventListener("load", onImgSettled, { once: true });
        img.addEventListener("error", onImgSettled, { once: true });
      }
    }

    return () => {
      ro.disconnect();
      for (const img of imgs) {
        img.removeEventListener("load", onImgSettled);
        img.removeEventListener("error", onImgSettled);
      }
    };
  }, [
    chapter.bookId,
    chapter.chapterIndex,
    renderedHtml,
    settings.fontSizePx,
    settings.fontFamily,
    settings.lineHeight,
    settings.marginHorizontalPx,
    bottomInsetPx,
    reportCurrentState,
  ]);

  // Explicit jump (from TOC / search / bookmark / highlight)
  useEffect(() => {
    if (!jumpRequest) return;
    const vp = viewportRef.current;
    const content = contentRef.current;
    if (!vp || !content) return;
    anchorOffsetRef.current = jumpRequest.charOffset;
    const pw = measurePageWidth(vp);
    requestAnimationFrame(() => {
      if (!contentRef.current) return;
      const total = measureRealPageCount(contentRef.current, pw);
      const targetIdx =
        jumpRequest.charOffset < 0
          ? Math.max(0, total - 1)
          : findPageForCharOffset(
              contentRef.current,
              jumpRequest.charOffset,
              pw,
              total
            );
      setPageCount(total);
      if (targetIdx !== pageIndexRef.current) {
        setPageIndex(targetIdx);
      }
      requestAnimationFrame(() => reportCurrentState(targetIdx, total));
    });
  }, [jumpRequest, reportCurrentState]);

  // Keep the spoken paragraph on screen when TTS reflows text onto the next page
  useEffect(() => {
    if (!ttsRange) return;
    const vp = viewportRef.current;
    const content = contentRef.current;
    if (!vp || !content) return;
    const pw = measurePageWidth(vp);
    const frame = requestAnimationFrame(() => {
      if (!contentRef.current) return;
      const total = measureRealPageCount(contentRef.current, pw);
      const targetIdx = findPageForCharOffset(
        contentRef.current,
        ttsRange.start,
        pw,
        total
      );
      setPageCount(total);
      if (targetIdx !== pageIndexRef.current) {
        anchorOffsetRef.current = ttsRange.start;
        setPageIndex(targetIdx);
        requestAnimationFrame(() => reportCurrentState(targetIdx, total));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [ttsRange, bottomInsetPx, reportCurrentState]);

  const navigateToPage = useCallback(
    (nextIdx: number) => {
      const total = pageCountRef.current;
      if (nextIdx < 0) {
        onPrevChapter();
        return;
      }
      if (nextIdx >= total) {
        onNextChapter();
        return;
      }
      if (isEink) {
        // En Modo Tinta: letras asentándose en papel en cada página y refresco completo cada 6 páginas
        einkTurnCountRef.current += 1;
        if (einkTurnCountRef.current % 6 === 0) {
          triggerEinkRefresh("full");
        }
        playEinkTextSettle();
        setInstantSnap(true);
        setPageIndex(nextIdx);
      } else {
        setInstantSnap(false);
        setPageIndex(nextIdx);
      }
      if (pageReportTimerRef.current !== null) {
        window.clearTimeout(pageReportTimerRef.current);
      }
      const activeChapterIdx = chapterIndexRef.current;
      pageReportTimerRef.current = window.setTimeout(() => {
        pageReportTimerRef.current = null;
        if (chapterIndexRef.current !== activeChapterIdx) return;
        reportCurrentState(nextIdx, total, activeChapterIdx);
      }, isEink ? 30 : 240);
    },
    [isEink, onPrevChapter, onNextChapter, playEinkTextSettle, reportCurrentState]
  );

  const goPrevPage = useCallback(() => {
    navigateToPage(pageIndexRef.current - 1);
  }, [navigateToPage]);

  const goNextPage = useCallback(() => {
    navigateToPage(pageIndexRef.current + 1);
  }, [navigateToPage]);

  // Desktop keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        goNextPage();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        goPrevPage();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNextPage, goPrevPage]);

  const handleTapAt = useCallback(
    (clientX: number) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
        return;
      }
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const relX = (clientX - rect.left) / Math.max(1, rect.width);
      // 25% left (prev), 50% center (toggle HUD), 25% right (next)
      if (relX < 0.25) {
        goPrevPage();
      } else if (relX > 0.75) {
        goNextPage();
      } else {
        onToggleChrome();
      }
    },
    [goPrevPage, goNextPage, onToggleChrome]
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only primary mouse button or touch
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointerRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      horizontal: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.horizontal && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      start.horizontal = true;
      setIsDragging(true);
    }
    if (start.horizontal) {
      setDragDx(dx);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dt = Date.now() - start.time;

    if (start.horizontal) {
      setIsDragging(false);
      setDragDx(0);
      const threshold = Math.min(72, pageWidth * 0.18);
      if (dx < -threshold) {
        goNextPage();
      } else if (dx > threshold) {
        goPrevPage();
      }
      return;
    }

    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 350) {
      const target = e.target as HTMLElement | null;
      const mark = target?.closest?.("mark[data-highlight-id]");
      const hlId = mark?.getAttribute("data-highlight-id");
      const sel = window.getSelection();
      if (selectionOpen) {
        const range = sel && sel.rangeCount > 0 && !sel.isCollapsed ? sel.getRangeAt(0) : null;
        const hitSelection = range
          ? Array.from(range.getClientRects()).some(
              (rect) =>
                e.clientX >= rect.left - 4 &&
                e.clientX <= rect.right + 4 &&
                e.clientY >= rect.top - 4 &&
                e.clientY <= rect.bottom + 4
            )
          : false;
        if (!hitSelection) {
          window.getSelection()?.removeAllRanges();
          onDismissSelectionRef.current?.();
          return;
        }
      }
      if (hlId && (!sel || sel.isCollapsed)) {
        onHighlightTap(hlId);
        return;
      }
      handleTapAt(e.clientX);
    }
  };

  const onPointerCancel = () => {
    pointerRef.current = null;
    setIsDragging(false);
    setDragDx(0);
  };

  const pad = settings.marginHorizontalPx;
  const colWidth = Math.max(120, pageWidth - pad * 2);
  // En Modo Tinta no arrastramos los píxeles de la página en vivo; el gesto dispara cambio discreto al soltar
  const translateX = -(pageIndex * pageWidth) + (isEink ? 0 : dragDx);

  const trackStyle: CSSProperties = {
    width: `${Math.max(1, pageCount) * pageWidth}px`,
    height: bottomInsetPx > 0 ? `calc(100% - ${bottomInsetPx}px)` : "100%",
    transform: `translate3d(${translateX}px, 0, 0)`,
    transition:
      isEink || isDragging || instantSnap
        ? "none"
        : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
  };

  const proseStyle: CSSProperties = {
    fontFamily: fontStack,
    fontSize: `${settings.fontSizePx}px`,
    lineHeight: settings.lineHeight,
    width: `${pageWidth}px`,
    paddingLeft: `${pad}px`,
    paddingRight: `${pad}px`,
    columnWidth: `${colWidth}px`,
    columnGap: `${pad * 2}px`,
  };

  return (
    <div
      ref={viewportRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className="reader-viewport-clip flex-1 select-text"
    >
      <div className="reader-track" style={trackStyle}>
        <div
          ref={contentRef}
          className={`reader-columns reader-prose ${
            isEink && einkGhosting ? "eink-page-ghosting" : ""
          }`}
          style={proseStyle}
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      </div>
    </div>
  );
}
