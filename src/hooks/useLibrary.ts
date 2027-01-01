import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/ipc";
import type { BookSummary } from "../types/book";

export function useLibrary(onlyFavorites = false) {
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const list = await api.listBooks(onlyFavorites);
      setBooks(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [onlyFavorites]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importFromUri = useCallback(
    async (uri: string, fileName?: string | null): Promise<BookSummary> => {
      const created = await api.importBookFromUri(uri, fileName);
      await refresh();
      return created;
    },
    [refresh]
  );

  const toggleFavorite = useCallback(
    async (bookId: string) => {
      await api.toggleFavorite(bookId);
      await refresh();
    },
    [refresh]
  );

  const deleteBook = useCallback(
    async (bookId: string) => {
      await api.deleteBook(bookId);
      await refresh();
    },
    [refresh]
  );

  return {
    books,
    loading,
    error,
    refresh,
    importFromUri,
    toggleFavorite,
    deleteBook,
  };
}
