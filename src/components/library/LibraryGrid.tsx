import { BookOpen, Compass, Plus } from "lucide-react";
import type { BookSummary } from "../../types/book";
import { BookCard } from "./BookCard";

interface LibraryGridProps {
  books: BookSummary[];
  layout: "list" | "grid";
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onOpen: (bookId: string) => void;
  onToggleFavorite: (bookId: string) => void;
  onRequestDelete: (book: BookSummary) => void;
  onLongPress?: (book: BookSummary) => void;
  onToggleSelect?: (bookId: string) => void;
  onImport: () => void;
  onGoExplore?: () => void;
}

export function LibraryGrid({
  books,
  layout,
  selectionMode = false,
  selectedIds,
  onOpen,
  onToggleFavorite,
  onRequestDelete,
  onLongPress,
  onToggleSelect,
  onImport,
  onGoExplore,
}: LibraryGridProps) {
  if (books.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-muted">
          <BookOpen className="h-5 w-5" />
        </div>
        <p className="text-sm font-semibold text-fg">Tu biblioteca está vacía</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
          Importa archivos EPUB, PDF, DOCX, TXT o MD desde tu dispositivo, o busca clásicos gratuitos en Explorar.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onImport}
            className="btn-primary flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>Importar libro</span>
          </button>
          {onGoExplore && (
            <button
              type="button"
              onClick={onGoExplore}
              className="btn-soft flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold"
            >
              <Compass className="h-4 w-4 text-brand" />
              <span>Explorar gratis</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (layout === "grid") {
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 py-3 sm:grid-cols-3">
        {books.map((book) => (
          <BookCard
            key={book.id}
            book={book}
            layout="grid"
            onOpen={onOpen}
            onToggleFavorite={onToggleFavorite}
            onRequestDelete={onRequestDelete}
            selectionMode={selectionMode}
            selected={selectedIds?.has(book.id) ?? false}
            onLongPress={onLongPress}
            onToggleSelect={onToggleSelect}
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      {books.map((book) => (
        <BookCard
          key={book.id}
          book={book}
          layout="list"
          onOpen={onOpen}
          onToggleFavorite={onToggleFavorite}
          onRequestDelete={onRequestDelete}
          selectionMode={selectionMode}
          selected={selectedIds?.has(book.id) ?? false}
          onLongPress={onLongPress}
          onToggleSelect={onToggleSelect}
        />
      ))}
    </div>
  );
}
