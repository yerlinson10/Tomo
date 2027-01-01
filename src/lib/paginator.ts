import { getRangeForOffsets } from "./offsets";

/**
 * Returns an integer pixel page width to prevent subpixel drift across
 * long chapters on fractional DPR Android displays (e.g. 2.625x / 2.75x).
 */
export function measurePageWidth(scroller: HTMLElement): number {
  return Math.max(1, Math.floor(scroller.clientWidth));
}

export function measurePageCount(scroller: HTMLElement, pageWidth: number): number {
  if (pageWidth <= 0) return 1;
  return Math.max(1, Math.ceil((scroller.scrollWidth - 2) / pageWidth));
}

export function getCurrentPageIndex(scroller: HTMLElement, pageWidth: number): number {
  if (pageWidth <= 0) return 0;
  return Math.max(0, Math.round(scroller.scrollLeft / pageWidth));
}

export function scrollToPage(
  scroller: HTMLElement,
  pageIndex: number,
  pageWidth: number,
  behavior: ScrollBehavior = "auto"
): void {
  const maxPage = Math.max(0, measurePageCount(scroller, pageWidth) - 1);
  const clamped = Math.min(maxPage, Math.max(0, pageIndex));
  scroller.scrollTo({
    left: clamped * pageWidth,
    behavior,
  });
}

/**
 * Finds the horizontal column page containing `charOffset` inside the
 * multi-column content element and scrolls cleanly to that page.
 */
export function scrollToCharOffset(
  scroller: HTMLElement,
  contentRoot: HTMLElement,
  charOffset: number,
  pageWidth: number
): number {
  if (charOffset <= 0 || pageWidth <= 0) {
    scroller.scrollTo({ left: 0, behavior: "auto" });
    return 0;
  }

  const range = getRangeForOffsets(contentRoot, charOffset, charOffset + 1);
  if (range) {
    const rects = range.getClientRects();
    const targetRect = rects[0] ?? range.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    if (targetRect && (targetRect.width > 0 || targetRect.height > 0)) {
      const absoluteX = targetRect.left - scrollerRect.left + scroller.scrollLeft;
      const pageIdx = Math.max(0, Math.floor(absoluteX / pageWidth));
      scrollToPage(scroller, pageIdx, pageWidth, "auto");
      return pageIdx;
    }
  }

  // Fallback by text proportion
  const totalLen = Math.max(1, contentRoot.textContent?.length ?? 1);
  const totalPages = measurePageCount(scroller, pageWidth);
  const pageIdx = Math.min(
    totalPages - 1,
    Math.max(0, Math.floor((charOffset / totalLen) * totalPages))
  );
  scrollToPage(scroller, pageIdx, pageWidth, "auto");
  return pageIdx;
}
