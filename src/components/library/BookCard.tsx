import { Heart, Trash2 } from "lucide-react";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import type { BookSummary } from "../../types/book";

interface BookCardProps {
  book: BookSummary;
  onOpen: (bookId: string) => void;
  onToggleFavorite: (bookId: string) => void;
  onDelete: (bookId: string) => void;
}

export function BookCard({
  book,
  onOpen,
  onToggleFavorite,
  onDelete,
}: BookCardProps) {
  const coverUrl = resolveLocalAssetUrl(book.coverPath);
  const pct = Math.round(book.progress * 100);

  return (
    <article className="flex gap-3 border-b border-line py-3">
      <button
        type="button"
        onClick={() => onOpen(book.id)}
        className="flex flex-1 gap-3 text-left active:opacity-80"
      >
        <div className="flex h-20 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-surface">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={book.title}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              {book.format}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h3 className="truncate text-sm font-semibold leading-snug text-fg">
              {book.title}
            </h3>
            <p className="truncate text-xs text-muted">
              {book.author || "Autor desconocido"} · {book.format.toUpperCase()}
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>{book.totalChapters} cap.</span>
              <span>{pct}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full bg-[var(--accent)]"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
      </button>

      <div className="flex flex-col items-center justify-between py-0.5">
        <button
          type="button"
          onClick={() => onToggleFavorite(book.id)}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-fg"
          aria-label={book.isFavorite ? "Quitar de favoritos" : "Marcar favorito"}
        >
          <Heart
            className="h-4 w-4"
            fill={book.isFavorite ? "currentColor" : "none"}
          />
        </button>
        <button
          type="button"
          onClick={() => onDelete(book.id)}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-[var(--danger)]"
          aria-label="Eliminar libro"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}
