import type { BookSummary } from "../../types/book";
import { BookCard } from "./BookCard";

interface LibraryGridProps {
  books: BookSummary[];
  onOpen: (bookId: string) => void;
  onToggleFavorite: (bookId: string) => void;
  onDelete: (bookId: string) => void;
}

export function LibraryGrid({
  books,
  onOpen,
  onToggleFavorite,
  onDelete,
}: LibraryGridProps) {
  if (books.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-sm font-medium text-fg">Sin libros todavía</p>
        <p className="mt-1 max-w-xs text-xs text-muted">
          Importa un archivo EPUB, TXT, MD, DOCX o PDF, o descarga clásicos desde Explorar.
        </p>
      </div>
    );
  }

  return (
    <div className="divide-y-0">
      {books.map((book) => (
        <BookCard
          key={book.id}
          book={book}
          onOpen={onOpen}
          onToggleFavorite={onToggleFavorite}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}
