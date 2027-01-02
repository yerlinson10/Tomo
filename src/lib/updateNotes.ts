const CHANGELOG_LINE = /^\s*(?:\*\*)?changelog\b/i;

export function prepareUpdateNotes(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (CHANGELOG_LINE.test(line) || /^\s*>?\s*\*\*changelog\b/i.test(line)) {
      break;
    }
    kept.push(line);
  }
  return kept.join("\n").trim();
}

export type UpdateNoteBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] };

export function parseUpdateNotes(raw: string): UpdateNoteBlock[] {
  const blocks: UpdateNoteBlock[] = [];
  let listItems: string[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    const text = paragraph.join(" ").trim();
    if (text) blocks.push({ type: "paragraph", text });
    paragraph = [];
  };

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: "list", items: listItems });
      listItems = [];
    }
  };

  for (const line of prepareUpdateNotes(raw).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      flushParagraph();
      flushList();
      blocks.push({ type: "heading", text: trimmed.replace(/^#{1,3}\s+/, "") });
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      flushParagraph();
      listItems.push(trimmed.replace(/^[-*]\s+/, ""));
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flushParagraph();
      flushList();
      paragraph.push(trimmed.replace(/^>\s?/, ""));
      flushParagraph();
      continue;
    }
    flushList();
    paragraph.push(trimmed);
  }

  flushParagraph();
  flushList();
  return blocks;
}
