import { motion } from "framer-motion";
import { Check, Heart, MoreVertical } from "lucide-react";
import { useLongPress } from "../../hooks/useLongPress";
import { resolveLocalAssetUrl } from "../../lib/ipc";
import type { BookSummary } from "../../types/book";

const COVER_TONES = [
  { bg: "#1E4D3E", fg: "#F3F7F4" },
  { bg: "#2B3D54", fg: "#F2F5FA" },
  { bg: "#4D332B", fg: "#FAF3F0" },
  { bg: "#3B3154", fg: "#F6F3FA" },
  { bg: "#4A4326", fg: "#FAF8EE" },
  { bg: "#232B2E", fg: "#F2F5F5" },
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
      className={`relative shrink-0 overflow-hidden rounded-lg border border-black/10 ${sizeClass}`}
      style={{
        ...(coverUrl ? undefined : { backgroundColor: tone.bg, color: tone.fg }),
        boxShadow: "0 4px 12px rgba(0, 0, 0, 0.12), inset -2px 0 0 rgba(255,255,255,0.18)",
      }}
    >
      {/* Physical book spine crease */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-2 border-r border-black/20 bg-black/15"
      />
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={title}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-full w-full flex-col justify-between p-2 pl-3">
          <div className="flex justify-end">
            <span className="rounded bg-black/25 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider">
              {format}
            </span>
          </div>
          <div className="space-y-0.5">
            <p className="font-editorial line-clamp-3 text-[11px] font-semibold leading-tight">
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
      <motion.article
        layout
        whileTap={{ scale: 0.97 }}
        transition={{ type: "spring", stiffness: 420, damping: 30 }}
        className="flex flex-col"
      >
        <button
          type="button"
          onClick={handleOpen}
          onPointerDown={longPress.onPointerDown}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
          className="group text-left"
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
              <span className="absolute left-2 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white">
                <Check className="h-3.5 w-3.5" />
              </span>
            )}
            {book.isRead && !selected && (
              <span className="absolute left-2 top-2 z-20 rounded-full bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                Leído
              </span>
            )}
            {pct > 0 && (
              <span className="tabular-nums absolute bottom-2 right-2 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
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
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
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
      </motion.article>
    );
  }

  return (
    <motion.article
      layout
      whileTap={{ scale: 0.99 }}
      transition={{ type: "spring", stiffness: 450, damping: 32 }}
      className={`card-tactile my-2.5 flex items-center gap-3.5 rounded-2xl p-3 ${
        selected ? "ring-2 ring-[var(--brand)]" : ""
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
            <span className="absolute left-1.5 top-1.5 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white">
              <Check className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h3 className="font-editorial line-clamp-2 text-[15px] font-semibold leading-snug text-fg">
              {book.title}
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted">
              {book.author || "Autor desconocido"}
              {book.series ? ` · ${book.series}` : ""}
              {book.isRead ? " · Leído" : ""}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="tabular-nums flex items-center justify-between text-[11px] text-muted">
              <span className="uppercase tracking-wide">
                {book.format} · {book.totalChapters} cap.
              </span>
              <span className="font-semibold text-brand">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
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
    </motion.article>
  );
}
