import { getRangeForOffsets } from "./offsets";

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
