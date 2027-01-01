import type { Highlight } from "../types/annotation";

/**
 * Strips any previously injected highlight `<mark data-highlight-id="...">`
 * wrappers, merging adjacent text nodes back so UTF-16 offsets stay canonical.
 */
function unwrapMarks(root: HTMLElement, selector: string) {
  const marks = root.querySelectorAll(selector);
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  });
  root.normalize();
}

export function clearHighlightMarks(root: HTMLElement): void {
  unwrapMarks(root, "mark[data-highlight-id]");
}

export function clearTtsMarks(root: HTMLElement): void {
  unwrapMarks(root, "mark[data-tts-paragraph], mark[data-tts-word]");
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

function collectTextSegments(root: HTMLElement): TextSegment[] {
  const segments: TextSegment[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cursor = 0;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const textNode = node as Text;
    const len = textNode.data.length;
    segments.push({ node: textNode, start: cursor, end: cursor + len });
    cursor += len;
  }
  return segments;
}

/**
 * Applies highlights non-destructively across arbitrary DOM tags (`<p>`, `<em>`,
 * `<strong>`) by slicing intersecting Text nodes from end to start so earlier
 * offsets remain valid during DOM mutations.
 */
export function applyHighlights(root: HTMLElement, highlights: Highlight[]): void {
  clearHighlightMarks(root);
  if (highlights.length === 0) return;

  const segments = collectTextSegments(root);
  if (segments.length === 0) return;

  // Plan slices per highlight
  interface Slice {
    node: Text;
    localStart: number;
    localEnd: number;
    id: string;
    color: string;
  }

  const slices: Slice[] = [];
  for (const hl of highlights) {
    if (hl.endOffset <= hl.startOffset) continue;
    for (const seg of segments) {
      if (seg.end <= hl.startOffset || seg.start >= hl.endOffset) continue;
      const localStart = Math.max(0, hl.startOffset - seg.start);
      const localEnd = Math.min(seg.node.data.length, hl.endOffset - seg.start);
      if (localEnd > localStart) {
        slices.push({
          node: seg.node,
          localStart,
          localEnd,
          id: hl.id,
          color: hl.color || "yellow",
        });
      }
    }
  }

  // Group by node and wrap from highest localEnd down to lowest
  const byNode = new Map<Text, Slice[]>();
  for (const slice of slices) {
    const list = byNode.get(slice.node);
    if (list) list.push(slice);
    else byNode.set(slice.node, [slice]);
  }

  for (const [textNode, nodeSlices] of byNode.entries()) {
    nodeSlices.sort((a, b) => b.localStart - a.localStart || b.localEnd - a.localEnd);
    let lastStart = textNode.data.length;
    for (const s of nodeSlices) {
      const clampedEnd = Math.min(s.localEnd, lastStart);
      if (clampedEnd <= s.localStart) continue;
      const range = document.createRange();
      range.setStart(textNode, s.localStart);
      range.setEnd(textNode, clampedEnd);
      const mark = document.createElement("mark");
      mark.setAttribute("data-highlight-id", s.id);
      mark.setAttribute("data-color", s.color);
      try {
        range.surroundContents(mark);
        lastStart = s.localStart;
      } catch {
        // Ignore overlapping edge case
      }
    }
  }
}

function wrapOffsetRange(
  root: HTMLElement,
  startOffset: number,
  endOffset: number,
  attrs: Record<string, string>
) {
  if (endOffset <= startOffset) return;
  const segments = collectTextSegments(root);
  const slices: Array<{ node: Text; localStart: number; localEnd: number }> = [];
  for (const seg of segments) {
    if (seg.end <= startOffset || seg.start >= endOffset) continue;
    const localStart = Math.max(0, startOffset - seg.start);
    const localEnd = Math.min(seg.node.data.length, endOffset - seg.start);
    if (localEnd > localStart) slices.push({ node: seg.node, localStart, localEnd });
  }
  for (let i = slices.length - 1; i >= 0; i -= 1) {
    const slice = slices[i];
    const range = document.createRange();
    range.setStart(slice.node, slice.localStart);
    range.setEnd(slice.node, slice.localEnd);
    const mark = document.createElement("mark");
    for (const [key, value] of Object.entries(attrs)) mark.setAttribute(key, value);
    try {
      range.surroundContents(mark);
    } catch {
      // Ignore overlapping edge case
    }
  }
}

export function applyTtsMarks(
  root: HTMLElement,
  range: {
    paragraphStart: number;
    paragraphEnd: number;
    wordStart: number;
    wordEnd: number;
  } | null
) {
  clearTtsMarks(root);
  if (!range) return;
  wrapOffsetRange(root, range.paragraphStart, range.paragraphEnd, {
    "data-tts-paragraph": "1",
  });
  wrapOffsetRange(root, range.wordStart, range.wordEnd, {
    "data-tts-word": "1",
  });
}
