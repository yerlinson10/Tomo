import type { ChapterMeta } from "../types/book";
import type { ReaderSettings } from "../types/settings";
import { getRangeForOffsets } from "./offsets";

/**
 * Fallback virtual page size when viewport dimensions are not yet measured.
 */
export const VIRTUAL_CHARS_PER_PAGE = 900;

export interface GlobalPaginationInfo {
  globalPage: number;
  totalPages: number;
  progress: number;
}

/**
 * Estimates how many characters fit on one rendered screen page given the
 * current viewport dimensions and typography settings.
 */
export function estimateCharsPerPage(
  viewportWidth: number,
  viewportHeight: number,
  settings: ReaderSettings
): number {
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return VIRTUAL_CHARS_PER_PAGE;
  }
  const colWidth = Math.max(120, viewportWidth - settings.marginHorizontalPx * 2);
  const avgCharWidth =
    settings.fontSizePx * (settings.fontFamily === "mono" ? 0.6 : 0.52);
  const charsPerLine = Math.max(12, colWidth / Math.max(6, avgCharWidth));
  const linePx = Math.max(12, settings.fontSizePx * settings.lineHeight);
  const linesPerPage = Math.max(4, viewportHeight / linePx);
  return Math.max(180, Math.round(charsPerLine * linesPerPage * 0.78));
}

function chapterPageCount(
  chIndex: number,
  charCount: number,
  measuredPages: Record<number, number>,
  charsPerPage: number
): number {
  const measured = measuredPages[chIndex];
  if (measured !== undefined && measured >= 1) {
    return measured;
  }
  const safeCpp = Math.max(180, charsPerPage);
  return Math.max(1, Math.ceil(Math.max(1, charCount) / safeCpp));
}

export function computeGlobalPagination(
  toc: ChapterMeta[],
  chapterIndex: number,
  pageIndex: number,
  pageCount: number,
  measuredPages: Record<number, number> = {},
  charsPerPage: number = VIRTUAL_CHARS_PER_PAGE
): GlobalPaginationInfo {
  const safeCount = Math.max(1, pageCount);
  const safeIdx = Math.min(safeCount - 1, Math.max(0, pageIndex));

  if (toc.length <= 1) {
    return {
      globalPage: safeIdx + 1,
      totalPages: safeCount,
      progress: Math.min(1, Math.max(0, (safeIdx + 1) / safeCount)),
    };
  }

  let totalPages = 0;
  let pagesBefore = 0;
  let totalChars = 0;
  let charsBefore = 0;
  let currentChapterChars = 1;

  for (let i = 0; i < toc.length; i++) {
    const ch = toc[i];
    const chChars = Math.max(1, ch.charCount);
    // Always use the exact live rendered pageCount for the current chapter so
    // every single page flip increments or decrements globalPage by exactly 1.
    const chPages =
      i === chapterIndex
        ? safeCount
        : chapterPageCount(i, chChars, measuredPages, charsPerPage);

    totalPages += chPages;
    totalChars += chChars;

    if (i < chapterIndex) {
      pagesBefore += chPages;
      charsBefore += chChars;
    } else if (i === chapterIndex) {
      currentChapterChars = chChars;
    }
  }

  const globalPage = Math.min(totalPages, Math.max(1, pagesBefore + safeIdx + 1));
  const withinFrac = (safeIdx + 1) / safeCount;
  const progress =
    totalChars > 0
      ? Math.min(1, Math.max(0, (charsBefore + withinFrac * currentChapterChars) / totalChars))
      : Math.min(1, Math.max(0, globalPage / Math.max(1, totalPages)));

  return { globalPage, totalPages, progress };
}

export function seekTargetForGlobalPage(
  toc: ChapterMeta[],
  targetPage: number,
  currentTotalPages: number,
  measuredPages: Record<number, number> = {},
  charsPerPage: number = VIRTUAL_CHARS_PER_PAGE
): { chapterIndex: number; charOffset: number } {
  const clampedTarget = Math.min(
    Math.max(1, Math.round(targetPage)),
    Math.max(1, currentTotalPages)
  );

  if (toc.length === 0) {
    return { chapterIndex: 0, charOffset: 0 };
  }

  if (toc.length === 1) {
    const totalChars = Math.max(0, toc[0].charCount);
    const frac = (clampedTarget - 1) / Math.max(1, currentTotalPages);
    return { chapterIndex: 0, charOffset: Math.floor(frac * totalChars) };
  }

  let accPages = 0;
  for (let i = 0; i < toc.length; i++) {
    const ch = toc[i];
    const chChars = Math.max(1, ch.charCount);
    const chPages = chapterPageCount(i, chChars, measuredPages, charsPerPage);
    if (clampedTarget <= accPages + chPages || i === toc.length - 1) {
      const pageInChapter = Math.max(0, clampedTarget - accPages - 1);
      const frac = pageInChapter / Math.max(1, chPages);
      return {
        chapterIndex: i,
        charOffset: Math.floor(frac * ch.charCount),
      };
    }
    accPages += chPages;
  }

  return { chapterIndex: toc.length - 1, charOffset: 0 };
}

export function measurePageWidth(viewport: HTMLElement): number {
  return Math.max(1, Math.floor(viewport.clientWidth));
}

/**
 * Measures the exact number of horizontal CSS columns actually occupied by
 * `contentRoot` by checking both `contentRoot.scrollWidth` and the bounding
 * rect of the end sentinel / last child. Immune to Chromium scroll-snap inflation.
 */
export function measureRealPageCount(
  contentRoot: HTMLElement,
  pageWidth: number
): number {
  if (pageWidth <= 0) return 1;
  const contentRect = contentRoot.getBoundingClientRect();
  let maxRight = contentRoot.scrollWidth;

  const sentinel = contentRoot.querySelector("[data-reader-end]");
  if (sentinel) {
    const r = sentinel.getBoundingClientRect();
    if (r.width > 0 || r.height > 0 || r.left !== 0) {
      const relRight = r.right - contentRect.left;
      if (relRight > 0) {
        maxRight = Math.max(maxRight, relRight);
      }
    }
  }

  return Math.max(1, Math.ceil((maxRight - 2) / pageWidth));
}

/**
 * Returns the 0-based page index containing `charOffset` inside `contentRoot`.
 * Works with translated multi-column layouts because both rects share the same
 * visual coordinate frame.
 */
export function findPageForCharOffset(
  contentRoot: HTMLElement,
  charOffset: number,
  pageWidth: number,
  pageCount: number
): number {
  if (charOffset <= 0 || pageWidth <= 0 || pageCount <= 1) return 0;

  const range = getRangeForOffsets(contentRoot, charOffset, charOffset + 1);
  if (range) {
    const rects = range.getClientRects();
    const targetRect = rects[0] ?? range.getBoundingClientRect();
    const rootRect = contentRoot.getBoundingClientRect();
    if (targetRect && (targetRect.width > 0 || targetRect.height > 0)) {
      const relX = targetRect.left - rootRect.left;
      if (relX >= 0) {
        return Math.min(pageCount - 1, Math.max(0, Math.floor(relX / pageWidth)));
      }
    }
  }

  const totalLen = Math.max(1, contentRoot.textContent?.length ?? 1);
  return Math.min(
    pageCount - 1,
    Math.max(0, Math.floor((charOffset / totalLen) * pageCount))
  );
}
