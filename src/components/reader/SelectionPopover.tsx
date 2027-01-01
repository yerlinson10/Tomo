import { Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { HighlightColor } from "../../types/annotation";

const COLORS: Array<{ id: HighlightColor; bg: string; label: string }> = [
  { id: "yellow", bg: "#facc15", label: "Amarillo" },
  { id: "green", bg: "#4ade80", label: "Verde" },
  { id: "blue", bg: "#60a5fa", label: "Azul" },
  { id: "pink", bg: "#f472b6", label: "Rosa" },
];

interface SelectionPopoverProps {
  mode: "create" | "edit";
  selectedText: string;
  initialColor?: string;
  initialNote?: string;
  onSave: (color: string, note: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

/**
 * Anchored bottom action bar instead of floating above the text so Android's
 * native copy/share selection toolbar never overlaps it.
 */
export function SelectionPopover({
  mode,
  selectedText,
  initialColor = "yellow",
  initialNote = "",
  onSave,
  onDelete,
  onClose,
}: SelectionPopoverProps) {
  const [color, setColor] = useState(initialColor);
  const [note, setNote] = useState(initialNote);

  useEffect(() => {
    setColor(initialColor);
    setNote(initialNote);
  }, [initialColor, initialNote, selectedText]);

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-line bg-elevated px-4 pt-3 pb-3 safe-bottom">
      <div className="mx-auto max-w-2xl space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 text-xs italic text-muted">
            “{selectedText}”
          </p>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setColor(c.id)}
                className={`h-7 w-7 rounded-full border-2 ${
                  color === c.id ? "border-[var(--fg)]" : "border-transparent"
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
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-[var(--danger)]"
                aria-label="Eliminar subrayado"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSave(color, note.trim())}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium"
            >
              {mode === "create" ? "Subrayar" : "Guardar"}
            </button>
          </div>
        </div>

        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Añadir nota opcional…"
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg outline-none placeholder:text-muted"
        />
      </div>
    </div>
  );
}
