import { Check, Heart, MoreVertical } from "lucide-react";
import { useState } from "react";
import { useLongPress } from "../../hooks/useLongPress";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import type { BookSummary } from "../../types/book";

const COVER_TONES = [
  { bg: "#7B3F2D", fg: "#FAF4EC" },
  { bg: "#3B5644", fg: "#F3F6F1" },
  { bg: "#5B4A38", fg: "#FAF5EB" },
  { bg: "#3B4B59", fg: "#F2F5F7" },
  { bg: "#785D2C", fg: "#FBF7EC" },
  { bg: "#3A332E", fg: "#F5F0E8" },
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
  size?: "sm" | "md" | "lg" | "grid" | "shelf";
}) {
  const coverUrl = resolveLocalAssetUrl(coverPath);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const showImage = Boolean(coverUrl) && !imgError;
  const tone = getBookTone(title);
  const sizeClass =
    size === "sm"
      ? "h-16 w-11"
      : size === "lg"
      ? "h-32 w-[88px]"
      : size === "shelf"
      ? "aspect-[2/3] w-28"
      : size === "grid"
      ? "aspect-[2/3] w-full"
      : "h-24 w-16";

  return (
    <div
      className={`book-cover-frame relative shrink-0 overflow-hidden rounded-[var(--radius-chip)] border border-ink/10 ${sizeClass}`}
      style={{
        ...(showImage && imgLoaded
          ? undefined
          : { backgroundColor: tone.bg, color: tone.fg }),
        boxShadow:
          "0 4px 12px -2px rgba(38, 33, 28, 0.14), inset -2px 0 0 rgba(255,250,240,0.16)",
      }}
    >
      {showImage ? (
        <>
          {!imgLoaded && (
            <div className="skeleton-shimmer absolute inset-0" aria-hidden="true" />
          )}
          <img
            src={coverUrl!}
            alt={title}
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={`h-full w-full object-cover transition-opacity duration-300 ${
              imgLoaded ? "opacity-100" : "opacity-0"
            }`}
            loading="lazy"
            draggable={false}
          />
        </>
      ) : (
        <div className="relative flex h-full w-full flex-col justify-between p-2.5 pl-3.5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-2 border-r border-black/15 bg-black/15"
          />
          <div className="flex justify-end">
            <span className="rounded-[6px] bg-black/20 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider">
              {format}
            </span>
          </div>
          <div className="space-y-0.5">
            <p className="line-clamp-3 text-[11px] font-semibold leading-tight">
              {title}
            </p>
            {author && (
              <p className="line-clamp-1 text-[9px] opacity-75">{author}</p>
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
  selectionMode?: boolean;
  selected?: boolean;
  onOpen: (bookId: string) => void;
  onToggleFavorite: (bookId: string) => void;
  onRequestDelete: (book: BookSummary) => void;
  onLongPress?: (book: BookSummary) => void;
  onToggleSelect?: (bookId: string) => void;
}

export function BookCard({
  book,
  layout,
  selectionMode = false,
  selected = false,
  onOpen,
  onToggleFavorite,
  onRequestDelete,
  onLongPress,
  onToggleSelect,
}: BookCardProps) {
  const pct = Math.round(book.progress * 100);
  const longPress = useLongPress(() => onLongPress?.(book));

  const handleOpen = () => {
    if (longPress.consumeClick()) return;
    if (selectionMode) {
      onToggleSelect?.(book.id);
      return;
    }
    onOpen(book.id);
  };

  if (layout === "grid") {
    return (
      <article className="flex flex-col">
        <button
          type="button"
          onClick={handleOpen}
          onPointerDown={longPress.onPointerDown}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
          className="group text-left transition-transform duration-100 active:scale-[0.97]"
        >
          <div className="relative">
            <BookCover
              title={book.title}
              author={book.author}
              format={book.format}
              coverPath={book.coverPath}
              size="grid"
            />
            {selected && (
              <span className="absolute left-2 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-terracotta text-on-terracotta">
                <Check className="h-3.5 w-3.5" />
              </span>
            )}
            {book.isRead && !selected && (
              <span className="absolute left-2 top-2 z-20 rounded-full bg-sage px-2 py-0.5 text-[9px] font-semibold text-on-terracotta">
                Leído
              </span>
            )}
            {pct > 0 && (
              <span className="tabular-nums absolute bottom-2 right-2 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-semibold text-white">
                {pct}%
              </span>
            )}
          </div>
          <h3 className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
            {book.title}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
            {book.author || book.format.toUpperCase()}
          </p>
        </button>

        <div className="mt-2 flex items-center justify-between">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                book.isRead ? "bg-sage" : "bg-terracotta"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="ml-2 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onToggleFavorite(book.id)}
              className="btn-icon flex h-7 w-7 items-center justify-center rounded-full text-ink-muted"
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
              className="btn-icon flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:text-ink"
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
    <article
      className={`flex items-center gap-3.5 border-b border-border/80 py-3.5 transition-colors active:bg-surface/60 ${
        selected ? "rounded-[var(--radius-control)] bg-terracotta-soft px-2.5" : ""
      }`}
    >
      <button
        type="button"
        onClick={handleOpen}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        className="flex min-w-0 flex-1 items-stretch gap-3.5 text-left"
      >
        <div className="relative">
          <BookCover
            title={book.title}
            author={book.author}
            format={book.format}
            coverPath={book.coverPath}
            size="md"
          />
          {selected && (
            <span className="absolute left-1.5 top-1.5 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-terracotta text-on-terracotta">
              <Check className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">
              {book.title}
            </h3>
            <p className="mt-0.5 truncate text-xs text-ink-muted">
              {book.author || "Autor desconocido"}
              {book.series ? ` · ${book.series}` : ""}
              {book.isRead ? " · Leído" : ""}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="tabular-nums flex items-center justify-between text-[11px] text-ink-subtle">
              <span className="uppercase tracking-wide">
                {book.format} · {book.totalChapters} cap.
              </span>
              <span
                className={`font-semibold ${
                  book.isRead ? "text-sage" : "text-terracotta"
                }`}
              >
                {pct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  book.isRead ? "bg-sage" : "bg-terracotta"
                }`}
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
          className="btn-icon flex h-9 w-9 items-center justify-center rounded-full text-ink-muted"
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
          className="btn-icon flex h-9 w-9 items-center justify-center rounded-full text-ink-muted hover:text-ink"
          aria-label="Opciones del libro"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}
