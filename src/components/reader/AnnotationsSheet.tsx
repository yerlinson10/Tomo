import { Bookmark as BookmarkIcon, Highlighter, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Bookmark, Highlight } from "../../types/annotation";
import { BottomSheet } from "../layout/BottomSheet";

interface AnnotationsSheetProps {
  open: boolean;
  onClose: () => void;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  onJump: (chapterIndex: number, charOffset: number) => void;
  onDeleteBookmark: (id: string) => void;
  onDeleteHighlight: (id: string) => void;
}

export function AnnotationsSheet({
  open,
  onClose,
  bookmarks,
  highlights,
  onJump,
  onDeleteBookmark,
  onDeleteHighlight,
}: AnnotationsSheetProps) {
  const [tab, setTab] = useState<"highlights" | "bookmarks">("highlights");

  return (
    <BottomSheet open={open} onClose={onClose} title="Notas y marcadores">
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab("highlights")}
          className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium ${
            tab === "highlights"
              ? "bg-accent border-transparent"
              : "border-line bg-surface text-muted"
          }`}
        >
          <Highlighter className="h-3.5 w-3.5" />
          <span>Subrayados ({highlights.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("bookmarks")}
          className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium ${
            tab === "bookmarks"
              ? "bg-accent border-transparent"
              : "border-line bg-surface text-muted"
          }`}
        >
          <BookmarkIcon className="h-3.5 w-3.5" />
          <span>Marcadores ({bookmarks.length})</span>
        </button>
      </div>

      {tab === "highlights" ? (
        highlights.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted">
            Mantén pulsado un texto en el lector para subrayar y añadir notas.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {highlights.map((hl) => (
              <li key={hl.id} className="flex items-start gap-2 py-3">
                <button
                  type="button"
                  onClick={() => {
                    onJump(hl.chapterIndex, hl.startOffset);
                    onClose();
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="line-clamp-3 border-l-2 border-line pl-2 text-xs text-fg">
                    {hl.selectedText}
                  </p>
                  {hl.note && (
                    <p className="mt-1 pl-2 text-[11px] text-muted">{hl.note}</p>
                  )}
                  <p className="mt-1 pl-2 text-[10px] text-muted">
                    Cap. {hl.chapterIndex + 1} · offset {hl.startOffset}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteHighlight(hl.id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center text-muted hover:text-[var(--danger)]"
                  aria-label="Eliminar subrayado"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : bookmarks.length === 0 ? (
        <p className="py-8 text-center text-xs text-muted">
          Sin marcadores guardados todavía.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {bookmarks.map((bm) => (
            <li key={bm.id} className="flex items-center gap-2 py-3">
              <button
                type="button"
                onClick={() => {
                  onJump(bm.chapterIndex, bm.charOffset);
                  onClose();
                }}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-medium text-fg">
                  {bm.label || `Cap. ${bm.chapterIndex + 1}`}
                </p>
                <p className="text-[11px] text-muted">
                  Cap. {bm.chapterIndex + 1} · offset {bm.charOffset}
                </p>
              </button>
              <button
                type="button"
                onClick={() => onDeleteBookmark(bm.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center text-muted hover:text-[var(--danger)]"
                aria-label="Eliminar marcador"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
