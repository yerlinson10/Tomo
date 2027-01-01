import { motion } from "framer-motion";
import { Check, Download, Loader2 } from "lucide-react";
import type { DownloadStage, RemoteBook } from "../../types/catalog";
import { BookCover } from "../library/BookCard";

interface RemoteBookRowProps {
  book: RemoteBook;
  downloadStage?: DownloadStage;
  onSelect: (book: RemoteBook) => void;
  onDownload: (book: RemoteBook) => void;
}

function sourceLabel(sourceId: string): string {
  if (sourceId.startsWith("gutendex:")) return "Gutenberg";
  if (sourceId.startsWith("openlibrary:")) return "Open Library";
  return "OPDS";
}

export function RemoteBookRow({
  book,
  downloadStage,
  onSelect,
  onDownload,
}: RemoteBookRowProps) {
  const isBusy =
    downloadStage === "downloading" || downloadStage === "processing";
  const isReady = downloadStage === "ready";

  return (
    <motion.div
      whileTap={{ scale: 0.99 }}
      transition={{ type: "spring", stiffness: 450, damping: 32 }}
      className="card-tactile my-2.5 flex items-center gap-3.5 rounded-2xl p-3"
    >
      <button
        type="button"
        onClick={() => onSelect(book)}
        className="flex min-w-0 flex-1 items-center gap-3.5 text-left transition-opacity active:opacity-75"
      >
        <BookCover
          title={book.title}
          author={book.author}
          format={book.format}
          coverPath={book.coverUrl}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <p className="font-editorial line-clamp-2 text-[15px] font-semibold leading-snug text-fg">
            {book.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted">
            {book.author || "Autor desconocido"}
          </p>
          {book.description && (
            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted">
              {book.description}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-fg">
              {sourceLabel(book.sourceId)}
            </span>
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
              {book.format}
              {book.language ? ` · ${book.language.toUpperCase()}` : ""}
              {book.publishYear ? ` · ${book.publishYear}` : ""}
            </span>
          </div>
        </div>
      </button>

      <button
        type="button"
        disabled={isBusy}
        onClick={(e) => {
          e.stopPropagation();
          onDownload(book);
        }}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-150 active:scale-90 disabled:opacity-60 ${
          isReady
            ? "border-transparent bg-brand"
            : "border-line bg-surface text-fg hover:border-[var(--brand)] hover:text-brand"
        }`}
        aria-label={`Descargar ${book.title}`}
      >
        {isBusy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : isReady ? (
          <Check className="h-4 w-4" />
        ) : (
          <Download className="h-4 w-4" />
        )}
      </button>
    </motion.div>
  );
}
