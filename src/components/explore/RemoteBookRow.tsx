import { Check, Download, Loader2 } from "lucide-react";
import type { DownloadStage, RemoteBook } from "../../types/catalog";
import { BookCover } from "../library/BookCard";

interface RemoteBookRowProps {
  book: RemoteBook;
  downloadStage?: DownloadStage;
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
  onDownload,
}: RemoteBookRowProps) {
  const isBusy =
    downloadStage === "downloading" || downloadStage === "processing";
  const isReady = downloadStage === "ready";

  return (
    <div className="flex items-center gap-3.5 border-b border-line py-3.5">
      <BookCover
        title={book.title}
        author={book.author}
        format={book.format}
        coverPath={book.coverUrl}
        size="sm"
      />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-fg">
          {book.title}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted">
          {book.author || "Autor desconocido"}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-fg">
            {sourceLabel(book.sourceId)}
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
            {book.format}
            {book.language ? ` · ${book.language}` : ""}
          </span>
        </div>
      </div>
      <button
        type="button"
        disabled={isBusy}
        onClick={() => onDownload(book)}
        className={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors disabled:opacity-60 ${
          isReady
            ? "border-transparent bg-accent"
            : "border-line bg-surface text-fg"
        }`}
        aria-label={`Descargar ${book.title}`}
      >
        {isBusy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : isReady ? (
          <>
            <Check className="h-3.5 w-3.5" />
            <span>Listo</span>
          </>
        ) : (
          <>
            <Download className="h-3.5 w-3.5" />
            <span>Bajar</span>
          </>
        )}
      </button>
    </div>
  );
}
