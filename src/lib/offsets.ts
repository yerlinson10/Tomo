/**
 * Deterministic UTF-16 offset mapping between DOM Ranges and chapter plain_text.
 * All stored offsets (progress, bookmarks, highlights) use UTF-16 code units
 * matching JS String.length and DOM Text node offsets.
 */

export function getRangeForOffsets(
  root: HTMLElement,
  startOffset: number,
  endOffset: number
): Range | null {
  if (endOffset < startOffset) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let currentOffset = 0;
  let startSet = false;
  let endSet = false;

  let node: Node | null;
  while ((node = walker.nextNode())) {
    const len = node.textContent?.length ?? 0;
    const nodeStart = currentOffset;
    const nodeEnd = currentOffset + len;

    if (!startSet && startOffset >= nodeStart && startOffset <= nodeEnd) {
      range.setStart(node, Math.max(0, startOffset - nodeStart));
      startSet = true;
    }
    if (startSet && endOffset >= nodeStart && endOffset <= nodeEnd) {
      range.setEnd(node, Math.max(0, endOffset - nodeStart));
      endSet = true;
      break;
    }
    currentOffset = nodeEnd;
  }

  if (!startSet) return null;
  if (!endSet) {
    range.collapse(true);
  }
  return range;
}

export function getSelectionOffsets(
  root: HTMLElement
): { startOffset: number; endOffset: number; selectedText: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }

  const startOffset = nodePointToOffset(root, range.startContainer, range.startOffset);
  const endOffset = nodePointToOffset(root, range.endContainer, range.endOffset);
  if (startOffset === null || endOffset === null || endOffset <= startOffset) {
    return null;
  }
  const selectedText = range.toString();
  if (!selectedText.trim()) return null;

  return { startOffset, endOffset, selectedText };
}

export function nodePointToOffset(
  root: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node: Node | null;

  if (targetNode.nodeType === Node.TEXT_NODE) {
    while ((node = walker.nextNode())) {
      if (node === targetNode) {
        return total + targetOffset;
      }
      total += node.textContent?.length ?? 0;
    }
    return null;
  }

  // Element node: sum text nodes before childNodes[targetOffset]
  const probe = document.createRange();
  probe.setStart(root, 0);
  try {
    probe.setEnd(targetNode, targetOffset);
  } catch {
    return null;
  }
  return probe.toString().length;
}

/**
 * Estimates the UTF-16 char offset currently visible at the top-left of a
 * horizontal paginated viewport by probing the visible text column.
 */
export function getVisibleCharOffset(
  scroller: HTMLElement,
  contentRoot: HTMLElement
): number {
  const rect = scroller.getBoundingClientRect();
  const sampleX = rect.left + Math.min(36, rect.width * 0.15);
  const sampleYs = [rect.top + 28, rect.top + 68, rect.top + 112];

  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (
      x: number,
      y: number
    ) => { offsetNode: Node; offset: number } | null;
  };

  for (const sampleY of sampleYs) {
    if (typeof doc.caretRangeFromPoint === "function") {
      const r = doc.caretRangeFromPoint(sampleX, sampleY);
      if (r && contentRoot.contains(r.startContainer)) {
        const off = nodePointToOffset(contentRoot, r.startContainer, r.startOffset);
        if (off !== null) return off;
      }
    } else if (typeof doc.caretPositionFromPoint === "function") {
      const pos = doc.caretPositionFromPoint(sampleX, sampleY);
      if (pos && contentRoot.contains(pos.offsetNode)) {
        const off = nodePointToOffset(contentRoot, pos.offsetNode, pos.offset);
        if (off !== null) return off;
      }
    }
  }

  // Fallback proportional calculation (works with translated track layouts)
  const totalLen = contentRoot.textContent?.length ?? 0;
  const contentRect = contentRoot.getBoundingClientRect();
  const scrolledPx = Math.max(0, rect.left - contentRect.left);
  const maxScroll = Math.max(1, contentRoot.scrollWidth - rect.width);
  const ratio = Math.min(1, Math.max(0, scrolledPx / maxScroll));
  return Math.round(ratio * totalLen);
}

/**
 * Detects the active PDF page number attribute on the block currently visible.
 */
export function getVisiblePdfPage(
  scroller: HTMLElement,
  contentRoot: HTMLElement
): number {
  const rect = scroller.getBoundingClientRect();
  const el = document.elementFromPoint(rect.left + rect.width * 0.4, rect.top + 80);
  if (el && contentRoot.contains(el)) {
    const withPage = el.closest("[data-pdf-page]");
    const num = Number(withPage?.getAttribute("data-pdf-page"));
    if (Number.isFinite(num) && num >= 1) return num;
  }
  const first = contentRoot.querySelector("[data-pdf-page]");
  const fallback = Number(first?.getAttribute("data-pdf-page"));
  return Number.isFinite(fallback) && fallback >= 1 ? fallback : 1;
}
