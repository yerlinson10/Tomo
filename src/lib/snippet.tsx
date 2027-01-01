import { Fragment } from "react";

/**
 * Safely renders SQLite FTS5 snippets delimited by `\x01` (mark start) and
 * `\x02` (mark end) as pure React nodes — never using `dangerouslySetInnerHTML`,
 * eliminating XSS if book text contains raw HTML/XML tags.
 */
export function SnippetText({ text }: { text: string }) {
  const parts: Array<{ content: string; highlighted: boolean }> = [];
  let cursor = 0;

  while (cursor < text.length) {
    const start = text.indexOf("\u0001", cursor);
    if (start === -1) {
      parts.push({ content: text.slice(cursor), highlighted: false });
      break;
    }
    if (start > cursor) {
      parts.push({ content: text.slice(cursor, start), highlighted: false });
    }
    const end = text.indexOf("\u0002", start + 1);
    if (end === -1) {
      parts.push({ content: text.slice(start + 1), highlighted: true });
      break;
    }
    parts.push({ content: text.slice(start + 1, end), highlighted: true });
    cursor = end + 1;
  }

  return (
    <>
      {parts.map((p, idx) =>
        p.highlighted ? (
          <mark
            key={idx}
            className="rounded bg-[var(--hl-yellow)] px-0.5 text-inherit"
          >
            {p.content}
          </mark>
        ) : (
          <Fragment key={idx}>{p.content}</Fragment>
        )
      )}
    </>
  );
}
