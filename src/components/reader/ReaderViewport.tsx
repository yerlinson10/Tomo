import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { applyHighlights } from "../../lib/highlighter";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import {
  getSelectionOffsets,
  getVisibleCharOffset,
  getVisiblePdfPage,
} from "../../lib/offsets";
import {
  getCurrentPageIndex,
  measurePageCount,
  measurePageWidth,
  scrollToCharOffset,
  scrollToPage,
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
    pageIndex: number;
    pageCount: number;
    charOffset: number;
    pdfPage: number;
  }) => void;
  onTextSelected: (
    selection: { startOffset: number; endOffset: number; selectedText: string } | null
  ) => void;
  onHighlightTap: (highlightId: string) => void;
}

function rewriteAssetImages(html: string): string {
  return html.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (_m, pre, src, post) => {
    const resolved = resolveLocalAssetUrl(src) ?? src;
    return `${pre}${resolved}${post}`;
  });
}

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
}: ReaderViewportProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [pageWidth, setPageWidth] = useState(360);
  const [pageCount, setPageCount] = useState(1);
  const anchorOffsetRef = useRef(initialOffset);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  const renderedHtml = useMemo(
    () => rewriteAssetImages(chapter.contentHtml),
    [chapter.contentHtml]
  );

  const fontStack =
    settings.fontFamily === "serif"
      ? '"Newsreader", "Lora", Georgia, "Times New Roman", serif'
      : settings.fontFamily === "mono"
      ? 'ui-monospace, "SF Mono", Menlo, monospace'
      : '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const emitPageState = useCallback(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const pw = measurePageWidth(scroller);
    const total = measurePageCount(scroller, pw);
    const idx = getCurrentPageIndex(scroller, pw);
    const off = getVisibleCharOffset(scroller, content);
    const pdfPage = getVisiblePdfPage(scroller, content);
    anchorOffsetRef.current = off;
    setPageCount(total);
    onPageChange({ pageIndex: idx, pageCount: total, charOffset: off, pdfPage });
  }, [onPageChange]);

  // Reset anchor when chapter changes
  useEffect(() => {
    anchorOffsetRef.current = initialOffset;
  }, [chapter.bookId, chapter.chapterIndex, initialOffset]);

  // Apply non-destructive highlight marks whenever chapter or highlights change
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    applyHighlights(content, chapter.highlights);
  }, [chapter.bookId, chapter.chapterIndex, chapter.highlights, renderedHtml]);

  // Listen to native selection with debounce to avoid fighting Android's selection handle drag
  useEffect(() => {
    let timer: number | null = null;
    const handleSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const content = contentRef.current;
        if (!content) return;
        onTextSelected(getSelectionOffsets(content));
      }, 150);
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [onTextSelected]);

  // Measure and restore position when chapter or typography settings change
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;

    const recalc = () => {
      const pw = measurePageWidth(scroller);
      setPageWidth(pw);
      scroller.style.setProperty("--page-width", `${pw}px`);
      requestAnimationFrame(() => {
        const total = measurePageCount(scroller, pw);
        setPageCount(total);
        scrollToCharOffset(scroller, content, anchorOffsetRef.current, pw);
        emitPageState();
      });
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [
    chapter.bookId,
    chapter.chapterIndex,
    renderedHtml,
    settings.fontSizePx,
    settings.fontFamily,
    settings.lineHeight,
    settings.marginHorizontalPx,
    emitPageState,
  ]);

  // Explicit jump (from TOC / search / bookmark / highlight)
  useEffect(() => {
    if (!jumpRequest) return;
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    anchorOffsetRef.current = jumpRequest.charOffset;
    const pw = measurePageWidth(scroller);
    requestAnimationFrame(() => {
      scrollToCharOffset(scroller, content, jumpRequest.charOffset, pw);
      emitPageState();
    });
  }, [jumpRequest, emitPageState]);

  const handleScroll = useCallback(() => {
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      emitPageState();
    }, 100);
  }, [emitPageState]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const goPrevPage = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const pw = measurePageWidth(scroller);
    const idx = getCurrentPageIndex(scroller, pw);
    if (idx > 0) {
      scrollToPage(scroller, idx - 1, pw, "smooth");
    } else {
      onPrevChapter();
    }
  }, [onPrevChapter]);

  const goNextPage = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const pw = measurePageWidth(scroller);
    const idx = getCurrentPageIndex(scroller, pw);
    const total = measurePageCount(scroller, pw);
    if (idx < total - 1) {
      scrollToPage(scroller, idx + 1, pw, "smooth");
    } else {
      onNextChapter();
    }
  }, [onNextChapter]);

  // Keyboard page navigation on desktop (Left/Right/PageUp/PageDown/Space)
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
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const rect = scroller.getBoundingClientRect();
      const relX = (clientX - rect.left) / Math.max(1, rect.width);
      // 25% left (prev), 50% center (toggle menus), 25% right (next)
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
    touchStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    const dt = Date.now() - start.time;
    if (dx < 12 && dy < 12 && dt < 350) {
      const target = e.target as HTMLElement | null;
      const mark = target?.closest?.("mark[data-highlight-id]");
      const hlId = mark?.getAttribute("data-highlight-id");
      const sel = window.getSelection();
      if (hlId && (!sel || sel.isCollapsed)) {
        onHighlightTap(hlId);
        return;
      }
      handleTapAt(e.clientX);
    }
  };

  // Exact CSS column math:
  // column-width = pageWidth - 2*pad AND column-gap = 2*pad ensures page k
  // always aligns at x = k * pageWidth with zero peeking of page k+1 on the right edge.
  const pad = settings.marginHorizontalPx;
  const colWidth = Math.max(120, pageWidth - pad * 2);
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
      ref={scrollerRef}
      onScroll={handleScroll}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      className="reader-scroll-container flex-1 select-text"
      style={{ ["--page-width" as string]: `${pageWidth}px` }}
    >
      {/* Invisible snap targets so Android WebView snaps reliably to every CSS column */}
      <div className="reader-snap-layer" aria-hidden="true">
        {Array.from({ length: pageCount }, (_, i) => (
          <div key={i} className="reader-snap-target" />
        ))}
      </div>

      <div
        ref={contentRef}
        className="reader-columns reader-prose"
        style={proseStyle}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    </div>
  );
}
