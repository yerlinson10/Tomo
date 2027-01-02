import { Check, Heart, MoreVertical } from "lucide-react";
import { useState } from "react";
import { useLongPress } from "../../hooks/useLongPress";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import type { BookSummary } from "../../types/book";

const COVER_TONES = [
  { bg: "#6F3626", bgDark: "#4B2217", fg: "#FBF4E8", accent: "#E7C48B" },
  { bg: "#2E4C3E", bgDark: "#1E342A", fg: "#F3F7F2", accent: "#C5D8C0" },
  { bg: "#314254", bgDark: "#1E2B38", fg: "#F2F5F8", accent: "#B8CCE0" },
  { bg: "#5A4634", bgDark: "#3B2D21", fg: "#FAF4E8", accent: "#DFC496" },
  { bg: "#6E5228", bgDark: "#4A3619", fg: "#FCF7EA", accent: "#F0D49B" },
  { bg: "#49344B", bgDark: "#302032", fg: "#F7F1F8", accent: "#D9BCDC" },
  { bg: "#35312D", bgDark: "#1F1C1A", fg: "#F5F0E8", accent: "#D4C6B0" },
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
  const isCompact = size === "sm";
  const isLarge = size === "grid" || size === "shelf" || size === "lg";
  const sizeClass =
    size === "sm"
      ? "h-16 w-11 book-cover-frame-sm"
      : size === "lg"
      ? "h-32 w-[88px]"
      : size === "shelf"
      ? "aspect-[2/3] w-28"
      : size === "grid"
      ? "aspect-[2/3] w-full"
      : "h-24 w-16";

  return (
    <div
      className={`book-cover-frame relative shrink-0 overflow-hidden border border-black/15 ${sizeClass}`}
      style={
        showImage && imgLoaded
          ? undefined
          : {
              background: `linear-gradient(155deg, ${tone.bg} 0%, ${tone.bgDark} 100%)`,
              color: tone.fg,
            }
      }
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
        <div
          className={`relative flex h-full w-full flex-col justify-between ${
            isCompact ? "p-1.5 pl-2.5" : isLarge ? "p-3 pl-4" : "p-2 pl-3"
          }`}
        >
          {/* Subtle editorial cloth-bound inset border */}
          {!isCompact && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-2 left-[11%] right-2 rounded-[2px] border"
              style={{ borderColor: tone.accent, opacity: 0.28 }}
            />
          )}

          {/* Top format tag */}
          <div className="relative z-[1] flex items-center justify-end">
            <span
              className={`rounded-[4px] border font-bold uppercase tracking-widest ${
                isCompact ? "px-1 py-0 text-[6px]" : "px-1.5 py-0.5 text-[8px]"
              }`}
              style={{
                borderColor: `${tone.accent}44`,
                backgroundColor: "rgba(0,0,0,0.22)",
                color: tone.accent,
              }}
            >
              {format}
            </span>
          </div>

          {/* Center / bottom editorial serif title & author */}
          <div className="relative z-[1] my-auto space-y-1.5 px-0.5 text-center">
            <p
              className={`font-editorial font-semibold leading-tight tracking-tight ${
                isCompact
                  ? "line-clamp-3 text-[8px]"
                  : isLarge
                  ? "line-clamp-4 text-[13px]"
                  : "line-clamp-3 text-[10px]"
              }`}
            >
              {title}
            </p>
            {!isCompact && (
              <div
                aria-hidden="true"
                className="mx-auto h-px w-6"
                style={{ backgroundColor: tone.accent, opacity: 0.55 }}
              />
            )}
            {author && !isCompact && (
              <p
                className={`line-clamp-1 uppercase tracking-wider ${
                  isLarge ? "text-[9px]" : "text-[7.5px]"
                }`}
                style={{ color: tone.accent, opacity: 0.9 }}
              >
                {author}
              </p>
            )}
          </div>

          {!isCompact && <div className="h-1" />}
        </div>
      )}

      {/* Realistic physical hardcover spine crease & ambient lighting overlay */}
      <div
        aria-hidden="true"
        className="book-cover-spine pointer-events-none absolute inset-0 z-10"
      />
      <div
        aria-hidden="true"
        className="book-cover-sheen pointer-events-none absolute inset-0 z-10"
      />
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
