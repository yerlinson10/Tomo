import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { OpdsCatalog } from "../../types/catalog";
import { BottomSheet } from "../layout/BottomSheet";

interface OpdsManagerSheetProps {
  open: boolean;
  onClose: () => void;
  catalogs: OpdsCatalog[];
  onAdd: (name: string, url: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onOpenFeed: (url: string) => void;
}

export function OpdsManagerSheet({
  open,
  onClose,
  catalogs,
  onAdd,
  onDelete,
  onOpenFeed,
}: OpdsManagerSheetProps) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await onAdd(name, url);
      setName("");
      setUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Catálogos OPDS">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2 pb-4">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre (ej. Standard Ebooks)"
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg outline-none placeholder:text-muted"
        />
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://.../opds"
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg outline-none placeholder:text-muted"
        />
        {error && <p className="text-[11px] text-[var(--danger)]">{error}</p>}
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-xs font-medium"
        >
          <Plus className="h-4 w-4" />
          <span>Añadir catálogo</span>
        </button>
      </form>

      <ul className="divide-y divide-[var(--border)]">
        {catalogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            Sin catálogos OPDS configurados todavía.
          </p>
        ) : (
          catalogs.map((cat) => (
            <li key={cat.id} className="flex items-center gap-2 py-2.5">
              <button
                type="button"
                onClick={() => {
                  onOpenFeed(cat.url);
                  onClose();
                }}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-medium text-fg">{cat.name}</p>
                <p className="truncate text-[11px] text-muted">{cat.url}</p>
              </button>
              <button
                type="button"
                onClick={() => void onDelete(cat.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center text-muted hover:text-[var(--danger)]"
                aria-label="Eliminar catálogo"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))
        )}
      </ul>
    </BottomSheet>
  );
}
