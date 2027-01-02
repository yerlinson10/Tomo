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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    let trimmedUrl = url.trim();
    if (!trimmedName) {
      setError("Escribe un nombre para el catálogo.");
      return;
    }
    if (!trimmedUrl) {
      setError("Escribe la URL del feed OPDS.");
      return;
    }
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      trimmedUrl = `https://${trimmedUrl}`;
    }
    setSubmitting(true);
    try {
      await onAdd(trimmedName, trimmedUrl);
      setName("");
      setUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Catálogos OPDS">
      <p className="pb-3 text-xs leading-relaxed text-ink-muted">
        Conecta cualquier servidor compatible con OPDS 1.2 o 2.0 (Calibre-Web,
        Kavita, Komga o bibliotecas abiertas).
      </p>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5 pb-4">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre (ej. Mi Calibre)"
          className="w-full rounded-xl border border-border bg-surface-raised px-3.5 py-2.5 text-xs text-ink outline-none placeholder:text-ink-subtle focus:border-brand"
        />
        <input
          type="text"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://servidor.com/opds"
          className="w-full rounded-xl border border-border bg-surface-raised px-3.5 py-2.5 text-xs text-ink outline-none placeholder:text-ink-subtle focus:border-brand"
        />
        {error && <p className="text-[11px] text-rust">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="btn-primary flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          <span>{submitting ? "Añadiendo…" : "Añadir catálogo OPDS"}</span>
        </button>
      </form>

      <ul className="divide-y divide-border">
        {catalogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">
            Sin catálogos OPDS personalizados todavía.
          </p>
        ) : (
          catalogs.map((cat) => (
            <li key={cat.id} className="flex items-center gap-2 py-3">
              <button
                type="button"
                onClick={() => {
                  onOpenFeed(cat.url);
                  onClose();
                }}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-semibold text-ink">{cat.name}</p>
                <p className="truncate text-[11px] text-ink-muted">{cat.url}</p>
              </button>
              <button
                type="button"
                onClick={() => void onDelete(cat.id)}
                className="btn-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-rust"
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
