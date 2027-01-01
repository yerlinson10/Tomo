import { Heart, MoreVertical } from "lucide-react";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import type { BookSummary } from "../../types/book";

const COVER_TONES = [
  { bg: "#2B3A42", fg: "#F4F1EA" },
  { bg: "#3F322A", fg: "#F7F2E8" },
  { bg: "#2E3B2F", fg: "#F1F4EE" },
  { bg: "#3C2A3E", fg: "#F5EEF6" },
  { bg: "#4A2E2B", fg: "#FAF0EE" },
  { bg: "#23272A", fg: "#F2F2F0" },
];

export function getBookTone(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COVER_TONES[h % COVER_TONES.length];
}

export function BookCover({
  title,
  author,
  format,
  coverPath,
  size = "md",
}: {
  title: string;
  author: string;
  format: string;
  coverPath: string | null;
  size?: "sm" | "md" | "lg" | "grid";
}) {
  const coverUrl = resolveLocalAssetUrl(coverPath);
  const tone = getBookTone(title);
  const sizeClass =
    size === "sm"
      ? "h-16 w-11"
      : size === "lg"
      ? "h-28 w-20"
      : size === "grid"
      ? "aspect-[2/3] w-full"
      : "h-24 w-16";

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-md border border-line ${sizeClass}`}
      style={coverUrl ? undefined : { backgroundColor: tone.bg, color: tone.fg }}
    >
      {/* Subtle book spine crease on the left edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-1.5 border-r border-black/15 bg-gradient-to-r from-black/15 to-transparent"
      />
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={title}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-full w-full flex-col justify-between p-2">
          <div className="flex items-center justify-between">
            <span className="h-full w-0.5 bg-current opacity-20" />
            <span className="rounded border border-current/30 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wider opacity-85">
              {format}
            </span>
          </div>
          <div className="space-y-0.5">
            <p className="line-clamp-3 font-serif text-[11px] font-semibold leading-tight">
              {title}
            </p>
            {author && (
              <p className="line-clamp-1 text-[9px] opacity-70">{author}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface BookCardProps {
  book: BookSummary;
  layout: "list" | "grid";
  onOpen: (bookId: string) => void;
  onToggleFavorite: (bookId: string) => void;
  onRequestDelete: (book: BookSummary) => void;
}

export function BookCard({
  book,
  layout,
  onOpen,
  onToggleFavorite,
  onRequestDelete,
}: BookCardProps) {
  const pct = Math.round(book.progress * 100);

  if (layout === "grid") {
    return (
      <article className="flex flex-col">
        <button
          type="button"
          onClick={() => onOpen(book.id)}
          className="group text-left active:opacity-80"
        >
          <div className="relative">
            <BookCover
              title={book.title}
              author={book.author}
              format={book.format}
              coverPath={book.coverPath}
              size="grid"
            />
            {pct > 0 && (
              <span className="tabular-nums absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                {pct}%
              </span>
            )}
          </div>
          <h3 className="font-editorial mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-fg">
            {book.title}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-muted">
            {book.author || book.format.toUpperCase()}
          </p>
        </button>

        <div className="mt-2 flex items-center justify-between">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full bg-brand transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="ml-2 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onToggleFavorite(book.id)}
              className="btn-icon flex h-7 w-7 items-center justify-center rounded-full text-muted"
              aria-label={book.isFavorite ? "Quitar de favoritos" : "Favorito"}
            >
              <Heart
                className="h-3.5 w-3.5"
                style={
                  book.isFavorite
                    ? { color: "var(--favorite)", fill: "var(--favorite)" }
                    : undefined
                }
              />
            </button>
            <button
              type="button"
              onClick={() => onRequestDelete(book)}
              className="btn-icon flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-fg"
              aria-label="Opciones del libro"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="flex items-center gap-3.5 border-b border-line py-3.5">
      <button
        type="button"
        onClick={() => onOpen(book.id)}
        className="flex min-w-0 flex-1 items-stretch gap-3.5 text-left active:opacity-80"
      >
        <BookCover
          title={book.title}
          author={book.author}
          format={book.format}
          coverPath={book.coverPath}
          size="md"
        />
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h3 className="font-editorial line-clamp-2 text-[15px] font-semibold leading-snug text-fg">
              {book.title}
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted">
              {book.author || "Autor desconocido"}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="tabular-nums flex items-center justify-between text-[11px] text-muted">
              <span className="uppercase tracking-wide">
                {book.format} · {book.totalChapters} cap.
              </span>
              <span className="font-medium text-fg">{pct}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-brand transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
      </button>

      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={() => onToggleFavorite(book.id)}
          className="btn-icon flex h-9 w-9 items-center justify-center rounded-full text-muted"
          aria-label={book.isFavorite ? "Quitar de favoritos" : "Marcar favorito"}
        >
          <Heart
            className="h-4 w-4"
            style={
              book.isFavorite
                ? { color: "var(--favorite)", fill: "var(--favorite)" }
                : undefined
            }
          />
        </button>
        <button
          type="button"
          onClick={() => onRequestDelete(book)}
          className="btn-icon flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-fg"
          aria-label="Opciones del libro"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}
