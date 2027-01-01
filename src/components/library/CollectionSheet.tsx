import { Plus } from "lucide-react";
import { useState } from "react";
import type { Collection } from "../../types/book";
import { BottomSheet } from "../layout/BottomSheet";

interface CollectionSheetProps {
  open: boolean;
  collections: Collection[];
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
  onPick: (collection: Collection) => void;
}

export function CollectionSheet({
  open,
  collections,
  onClose,
  onCreate,
  onPick,
}: CollectionSheetProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <BottomSheet open={open} onClose={onClose} title="Colecciones">
      <div className="space-y-3 pb-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            void onCreate(name)
              .then(() => setName(""))
              .catch((err) => setError(err instanceof Error ? err.message : String(err)));
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nueva colección"
            className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg outline-none"
          />
          <button
            type="submit"
            className="btn-primary flex h-10 w-10 items-center justify-center rounded-xl"
            aria-label="Crear colección"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>
        {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
        {collections.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">
            Aún no hay colecciones. Crea una para agrupar tus libros.
          </p>
        ) : (
          <div className="space-y-1.5">
            {collections.map((collection) => (
              <button
                key={collection.id}
                type="button"
                onClick={() => onPick(collection)}
                className="btn-soft flex w-full items-center justify-between rounded-xl px-3 py-3 text-left text-sm"
              >
                <span className="font-medium text-fg">{collection.name}</span>
                <span className="text-xs text-muted">{collection.bookCount}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
