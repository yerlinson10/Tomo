import { Download } from "lucide-react";
import type { RemoteBook } from "../../types/catalog";

interface RemoteBookRowProps {
  book: RemoteBook;
  onDownload: (book: RemoteBook) => void;
}

export function RemoteBookRow({ book, onDownload }: RemoteBookRowProps) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-3">
      <div className="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-surface">
        {book.coverUrl ? (
          <img
            src={book.coverUrl}
            alt={book.title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="text-[9px] font-semibold uppercase text-muted">
            {book.format}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">{book.title}</p>
        <p className="truncate text-xs text-muted">
          {book.author || "Autor desconocido"}
        </p>
        <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted">
          {book.format}
          {book.language ? ` · ${book.language}` : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onDownload(book)}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg"
        aria-label={`Descargar ${book.title}`}
      >
        <Download className="h-4 w-4" />
      </button>
    </div>
  );
}
