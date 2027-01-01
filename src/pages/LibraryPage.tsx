import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  Heart,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BottomSheet } from "../components/layout/BottomSheet";
import { BookCover } from "../components/library/BookCard";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { useLibrary } from "../hooks/useLibrary";
import { api } from "../lib/ipc";
import type { BookSummary, SearchHit } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";

type LibraryFilter = "all" | "favorites" | "epub" | "pdf";

interface LibraryPageProps {
  downloads: DownloadProgressEvent[];
  refreshToken: number;
  onDismissDownload: (id: string) => void;
  onOpenBook: (
    bookId: string,
    jump?: { chapterIndex: number; charOffset: number }
  ) => void;
  onGoExplore: () => void;
}

export function LibraryPage({
  downloads,
  refreshToken,
  onDismissDownload,
  onOpenBook,
  onGoExplore,
}: LibraryPageProps) {
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [importing, setImporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [menuBook, setMenuBook] = useState<BookSummary | null>(null);

  const { books, loading, error, refresh, importFromUri, toggleFavorite, deleteBook } =
    useLibrary(false);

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
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const filteredBooks = useMemo(() => {
    return books.filter((b) => {
      if (filter === "favorites") return b.isFavorite;
      if (filter === "epub") return b.format === "epub";
      if (filter === "pdf") return b.format === "pdf";
      return true;
    });
  }, [books, filter]);

  const continueBook = useMemo(() => {
    if (filter !== "all" || searchQuery.trim()) return null;
    return books.find((b) => b.lastReadAt !== null) ?? books[0] ?? null;
  }, [books, filter, searchQuery]);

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
          <div>
            <h1 className="font-editorial text-2xl font-bold tracking-tight">Tomo</h1>
            <p className="text-[11px] text-muted">
              {books.length} {books.length === 1 ? "libro" : "libros"} en tu estantería
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLayout((l) => (l === "list" ? "grid" : "list"))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-fg"
              aria-label="Cambiar vista"
            >
              {layout === "list" ? (
                <LayoutGrid className="h-4 w-4" />
              ) : (
                <List className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImport()}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{importing ? "Importando…" : "Importar"}</span>
            </button>
          </div>
        </div>

        <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 focus-within:border-[var(--fg)]">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar texto en tus libros (FTS5)…"
            className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-app hover:text-fg"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {!searchQuery.trim() && (
          <div className="no-scrollbar mx-auto mt-2.5 flex max-w-2xl gap-1.5 overflow-x-auto">
            {(
              [
                ["all", "Todos"],
                ["favorites", "Favoritos"],
                ["epub", "EPUB"],
                ["pdf", "PDF"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  filter === id
                    ? "bg-accent border-transparent"
                    : "border-line bg-surface text-muted"
                }`}
              >
                {label}
              </button>
            ))}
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
            <div className="my-3 rounded-xl border border-[var(--danger)] px-3 py-2.5 text-xs text-[var(--danger)]">
              {statusError || error}
            </div>
          )}

          {searchQuery.trim() ? (
            searching ? (
              <p className="py-10 text-center text-xs text-muted">Buscando…</p>
            ) : searchHits.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted">
                Sin coincidencias para “{searchQuery}”.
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
                      className="w-full py-3.5 text-left active:opacity-80"
                    >
                      <p className="text-xs font-semibold text-fg">
                        {hit.bookTitle}
                      </p>
                      <p className="text-[11px] text-muted">
                        Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                      </p>
                      <p
                        className="mt-1 text-xs leading-relaxed text-fg [&_mark]:rounded [&_mark]:bg-[var(--hl-yellow)] [&_mark]:px-0.5 [&_mark]:text-inherit"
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
            <>
              {continueBook && books.length > 0 && (
                <section className="mt-4 mb-2 rounded-xl border border-line bg-surface p-3.5">
                  <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted">
                    {continueBook.lastReadAt ? "Continuar leyendo" : "Listo para leer"}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenBook(continueBook.id)}
                    className="flex w-full items-stretch gap-3.5 text-left active:opacity-85"
                  >
                    <BookCover
                      title={continueBook.title}
                      author={continueBook.author}
                      format={continueBook.format}
                      coverPath={continueBook.coverPath}
                      size="lg"
                    />
                    <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                      <div>
                        <h2 className="font-editorial line-clamp-2 text-lg font-bold leading-snug text-fg">
                          {continueBook.title}
                        </h2>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {continueBook.author || continueBook.format.toUpperCase()}
                        </p>
                      </div>

                      <div className="space-y-2">
                        <div className="tabular-nums flex items-center justify-between text-[11px] text-muted">
                          <span>
                            Cap. {continueBook.currentChapter + 1} /{" "}
                            {continueBook.totalChapters}
                          </span>
                          <span className="font-semibold text-fg">
                            {Math.round(continueBook.progress * 100)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-app">
                          <div
                            className="h-full bg-[var(--accent)]"
                            style={{
                              width: `${Math.round(continueBook.progress * 100)}%`,
                            }}
                          />
                        </div>
                        <div className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
                          <span>Abrir libro</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </div>
                      </div>
                    </div>
                  </button>
                </section>
              )}

              <LibraryGrid
                books={filteredBooks}
                layout={layout}
                onOpen={(id) => onOpenBook(id)}
                onToggleFavorite={(id) => void toggleFavorite(id)}
                onRequestDelete={(book) => setMenuBook(book)}
                onImport={() => void handleImport()}
                onGoExplore={onGoExplore}
              />
            </>
          )}
        </div>
      </main>

      <BottomSheet
        open={menuBook !== null}
        onClose={() => setMenuBook(null)}
        title="Detalles del libro"
      >
        {menuBook && (
          <div className="space-y-4 pb-2">
            <div className="flex gap-3.5">
              <BookCover
                title={menuBook.title}
                author={menuBook.author}
                format={menuBook.format}
                coverPath={menuBook.coverPath}
                size="md"
              />
              <div className="min-w-0 flex-1 space-y-1 py-0.5">
                <h3 className="font-editorial line-clamp-2 text-base font-bold leading-snug text-fg">
                  {menuBook.title}
                </h3>
                <p className="truncate text-xs text-muted">
                  {menuBook.author || "Autor desconocido"}
                </p>
                <p className="tabular-nums pt-1 text-[11px] uppercase tracking-wide text-muted">
                  {menuBook.format} · {menuBook.totalChapters} cap. ·{" "}
                  {Math.round(menuBook.progress * 100)}% leído
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const id = menuBook.id;
                setMenuBook(null);
                onOpenBook(id);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3 text-sm font-semibold"
            >
              <span>Abrir en el lector</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  void toggleFavorite(menuBook.id);
                  setMenuBook(null);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm font-medium text-fg"
              >
                <Heart
                  className="h-4 w-4"
                  fill={menuBook.isFavorite ? "currentColor" : "none"}
                />
                <span>
                  {menuBook.isFavorite ? "Quitar de favoritos" : "Añadir a favoritos"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void deleteBook(menuBook.id);
                  setMenuBook(null);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-[var(--danger)] px-4 py-3 text-left text-sm font-medium text-[var(--danger)]"
              >
                <Trash2 className="h-4 w-4" />
                <span>Eliminar de la biblioteca</span>
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
