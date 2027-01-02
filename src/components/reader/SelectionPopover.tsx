import {
  Bookmark,
  BookMarked,
  Globe,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HighlightColor } from "../../types/annotation";

const COLORS: Array<{ id: HighlightColor; bg: string; label: string }> = [
  { id: "yellow", bg: "#facc15", label: "Amarillo" },
  { id: "green", bg: "#4ade80", label: "Verde" },
  { id: "blue", bg: "#60a5fa", label: "Azul" },
  { id: "pink", bg: "#f472b6", label: "Rosa" },
];

export interface SelectionAnchor {
  top: number;
  bottom: number;
}

interface SelectionPopoverProps {
  mode: "create" | "edit";
  selectedText: string;
  anchor?: SelectionAnchor | null;
  initialColor?: string;
  initialNote?: string;
  onSave: (color: string, note: string) => void;
  onDelete?: () => void;
  onClose: () => void;
  onLookup?: () => void;
  onSpeak?: () => void;
  onSearchWeb?: () => void;
  onAddBookmark?: () => void;
  onInteractStart?: () => void;
  onInteractEnd?: () => void;
}

const ACTIONS = [
  { key: "lookup", label: "Diccionario", icon: BookMarked },
  { key: "speak", label: "Escuchar", icon: Volume2 },
  { key: "search", label: "Buscar", icon: Globe },
  { key: "bookmark", label: "Marcador", icon: Bookmark },
] as const;

function overlaps(anchor: SelectionAnchor, top: number, bottom: number) {
  return anchor.bottom > top + 6 && anchor.top < bottom - 6;
}

export function SelectionPopover({
  mode,
  selectedText,
  anchor = null,
  initialColor = "yellow",
  initialNote = "",
  onSave,
  onDelete,
  onClose,
  onLookup,
  onSpeak,
  onSearchWeb,
  onAddBookmark,
  onInteractStart,
  onInteractEnd,
}: SelectionPopoverProps) {
  const [color, setColor] = useState(initialColor);
  const [note, setNote] = useState(initialNote);
  const [noteOpen, setNoteOpen] = useState(Boolean(initialNote));
  const [placeTop, setPlaceTop] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setColor(initialColor);
    setNote(initialNote);
    setNoteOpen(Boolean(initialNote));
  }, [initialColor, initialNote, selectedText]);

  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const height = sheet.getBoundingClientRect().height;
    const viewport = window.innerHeight;
    if (!anchor) {
      setPlaceTop(false);
      return;
    }
    const bottomBandTop = viewport - height - 12;
    const topBandBottom = height + 12;
    const hitsBottom = overlaps(anchor, bottomBandTop, viewport);
    const hitsTop = overlaps(anchor, 0, topBandBottom);
    if (hitsBottom && !hitsTop) {
      setPlaceTop(true);
      return;
    }
    if (hitsBottom && hitsTop) {
      setPlaceTop(anchor.top > viewport - anchor.bottom);
      return;
    }
    setPlaceTop(false);
  }, [anchor, noteOpen, selectedText]);

  const handlers = {
    lookup: onLookup,
    speak: onSpeak,
    search: onSearchWeb,
    bookmark: onAddBookmark,
  };

  return (
    <motion.div
      ref={sheetRef}
      initial={{ y: placeTop ? -24 : 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className={`fixed left-0 right-0 z-50 px-3 ${
        placeTop ? "top-0 pt-3 safe-top" : "bottom-0 pb-3 safe-bottom"
      }`}
      onPointerDown={(e) => {
        e.stopPropagation();
        onInteractStart?.();
      }}
      onPointerUp={() => onInteractEnd?.()}
      onPointerCancel={() => onInteractEnd?.()}
    >
      <div className="eink-ink-appear mx-auto max-w-2xl rounded-[28px] border border-line bg-elevated px-4 pb-3 pt-3 shadow-[var(--card-shadow)]">
        <div className="flex items-start justify-between gap-3">
          <p className="font-editorial line-clamp-2 text-[15px] leading-relaxed text-fg">
            “{selectedText}”
          </p>
          <button
            type="button"
            onClick={onClose}
            className="btn-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-muted"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2">
          {ACTIONS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={handlers[key]}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-brand-soft px-1 py-2 text-[11px] font-semibold text-brand transition-transform active:scale-95"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-brand shadow-sm">
                <Icon className="h-4 w-4" />
              </span>
              {label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="eink-monochrome flex items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setColor(c.id)}
                className={`h-8 w-8 rounded-full border border-border transition-transform active:scale-95 ${
                  color === c.id ? "ring-2 ring-[var(--fg)] ring-offset-2 ring-offset-[var(--surface-elevated)]" : ""
                }`}
                style={{ backgroundColor: c.bg }}
                aria-label={c.label}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {mode === "edit" && onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-line text-[var(--danger)]"
                aria-label="Eliminar subrayado"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSave(color, note.trim())}
              className="btn-primary rounded-full px-4 py-2.5 text-xs font-semibold"
            >
              {mode === "create" ? "Subrayar" : "Guardar"}
            </button>
          </div>
        </div>

        {noteOpen ? (
          <textarea
            ref={noteRef}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onFocus={() => {
              window.getSelection()?.removeAllRanges();
            }}
            rows={2}
            placeholder="Escribe una nota…"
            className="mt-3 w-full resize-none rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm text-fg outline-none placeholder:text-muted focus:border-[var(--brand)]"
            autoFocus={!initialNote}
          />
        ) : (
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className="mt-3 w-full rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-left text-sm text-muted"
          >
            Escribe una nota…
          </button>
        )}
      </div>
    </motion.div>
  );
}
