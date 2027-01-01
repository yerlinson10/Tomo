import { open } from "@tauri-apps/plugin-dialog";
import { Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { useLibrary } from "../hooks/useLibrary";
import { api } from "../lib/ipc";
import type { SearchHit } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";

interface LibraryPageProps {
  downloads: DownloadProgressEvent[];
  refreshToken: number;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string, jump?: { chapterIndex: number; charOffset: number }) => void;
}

export function LibraryPage({
  downloads,
  refreshToken,
  onDismissDownload,
  onOpenBook,
}: LibraryPageProps) {
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const { books, loading, error, refresh, importFromUri, toggleFavorite, deleteBook } =
    useLibrary(onlyFavorites);

  useEffect(() => {
    if (refreshToken > 0) void refresh();
  }, [refreshToken, refresh]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchLibrary(q, 40)
        .then(setSearchHits)
        .catch(() => setSearchHits([]))
        .finally(() => setSearching(false));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleImport = async () => {
    setStatusError(null);
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Libros",
            extensions: ["epub", "txt", "md", "docx", "pdf"],
          },
        ],
      });
      if (!selected || typeof selected !== "string") return;
      setImporting(true);
      const name = selected.split(/[/\\]/).pop() ?? null;
      await importFromUri(selected, name);
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line px-4 pb-3 pt-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <h1 className="text-lg font-semibold tracking-tight">Tomo</h1>
          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImport()}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{importing ? "Importando…" : "Importar"}</span>
          </button>
        </div>

        <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
          <Search className="h-4 w-4 text-muted" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar en toda la biblioteca (FTS5)…"
            className="w-full bg-transparent text-xs text-fg outline-none placeholder:text-muted"
          />
        </div>

        {!searchQuery.trim() && (
          <div className="mx-auto mt-2.5 flex max-w-2xl gap-2">
            <button
              type="button"
              onClick={() => setOnlyFavorites(false)}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                !onlyFavorites
                  ? "bg-accent border-transparent"
                  : "border-line bg-surface text-muted"
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setOnlyFavorites(true)}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                onlyFavorites
                  ? "bg-accent border-transparent"
                  : "border-line bg-surface text-muted"
              }`}
            >
              Favoritos
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={(id) => onOpenBook(id)}
          />
          {(error || statusError) && (
            <div className="my-3 rounded-lg border border-[var(--danger)] px-3 py-2 text-xs text-[var(--danger)]">
              {statusError || error}
            </div>
          )}

          {searchQuery.trim() ? (
            searching ? (
              <p className="py-10 text-center text-xs text-muted">Buscando…</p>
            ) : searchHits.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted">
                Sin coincidencias en tu biblioteca.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {searchHits.map((hit, i) => (
                  <li key={`${hit.bookId}-${hit.chapterIndex}-${i}`}>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenBook(hit.bookId, {
                          chapterIndex: hit.chapterIndex,
                          charOffset: hit.matchOffset,
                        })
                      }
                      className="w-full py-3 text-left"
                    >
                      <p className="text-xs font-semibold text-fg">
                        {hit.bookTitle}
                      </p>
                      <p className="text-[11px] text-muted">
                        Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                      </p>
                      <p
                        className="mt-1 text-xs text-fg [&_mark]:bg-[var(--hl-yellow)] [&_mark]:text-inherit"
                        dangerouslySetInnerHTML={{ __html: hit.snippet }}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : loading ? (
            <p className="py-12 text-center text-xs text-muted">Cargando…</p>
          ) : (
            <LibraryGrid
              books={books}
              onOpen={(id) => onOpenBook(id)}
              onToggleFavorite={(id) => void toggleFavorite(id)}
              onDelete={(id) => {
                if (window.confirm("¿Eliminar este libro de la biblioteca?")) {
                  void deleteBook(id);
                }
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
