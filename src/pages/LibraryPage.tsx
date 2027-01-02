import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  BookMarked,
  Check,
  FolderPlus,
  Heart,
  LayoutGrid,
  List,
  Moon,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppMenuButton } from "../components/layout/AppMenu";
import { BottomSheet } from "../components/layout/BottomSheet";
import { BookCover } from "../components/library/BookCard";
import { BookEditSheet } from "../components/library/BookEditSheet";
import { CollectionSheet } from "../components/library/CollectionSheet";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { GoalRing } from "../components/progress/GoalRing";
import { useLibrary } from "../hooks/useLibrary";
import type { useReadingStats } from "../hooks/useReadingStats";
import { api } from "../lib/ipc";
import { SnippetText } from "../lib/snippet";
import type { BookSummary, Collection, SearchHit } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";
import type { ReaderTheme } from "../types/settings";

type LibraryFilter = "all" | "favorites" | "read" | "epub" | "pdf";
type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface LibraryPageProps {
  downloads: DownloadProgressEvent[];
  refreshToken: number;
  theme: ReaderTheme;
  statsSummary: StatsSummary;
  onCycleTheme: () => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (
    bookId: string,
    jump?: { chapterIndex: number; charOffset: number }
  ) => void;
  onGoExplore: () => void;
  onGoProgress: () => void;
  onBooksLoaded?: (books: BookSummary[]) => void;
  onOpenMenu: () => void;
}

export function LibraryPage({
  downloads,
  refreshToken,
  theme,
  statsSummary,
  onCycleTheme,
  onDismissDownload,
  onOpenBook,
  onGoExplore,
  onGoProgress,
  onBooksLoaded,
  onOpenMenu,
}: LibraryPageProps) {
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [menuBook, setMenuBook] = useState<BookSummary | null>(null);
  const [editBook, setEditBook] = useState<BookSummary | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [collectionBooks, setCollectionBooks] = useState<BookSummary[] | null>(null);
  const [collectionSheet, setCollectionSheet] = useState<"manage" | "assign" | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const searchSeqRef = useRef(0);

  const { books, loading, error, refresh, toggleFavorite, deleteBook } =
    useLibrary(false);

  const loadCollections = async () => {
    try {
      setCollections(await api.listCollections());
    } catch {
      setCollections([]);
    }
  };

  useEffect(() => {
    void loadCollections();
  }, [refreshToken]);

  useEffect(() => {
    if (!collectionId) {
      setCollectionBooks(null);
      return;
    }
    void api.listCollectionBooks(collectionId).then(setCollectionBooks).catch(() => {
      setCollectionBooks([]);
    });
  }, [collectionId, books]);

  useEffect(() => {
    if (refreshToken > 0) void refresh();
  }, [refreshToken, refresh]);

  useEffect(() => {
    onBooksLoaded?.(books);
  }, [books, onBooksLoaded]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      searchSeqRef.current += 1;
      setSearchHits([]);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const seq = ++searchSeqRef.current;
      setSearching(true);
      api
        .searchLibrary(q, 40)
        .then((res) => {
          if (seq === searchSeqRef.current) setSearchHits(res);
        })
        .catch(() => {
          if (seq === searchSeqRef.current) setSearchHits([]);
        })
        .finally(() => {
          if (seq === searchSeqRef.current) setSearching(false);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const sourceBooks = collectionBooks ?? books;

  const filteredBooks = useMemo(() => {
    return sourceBooks.filter((b) => {
      if (filter === "favorites") return b.isFavorite;
      if (filter === "read") return b.isRead;
      if (filter === "epub") return b.format === "epub";
      if (filter === "pdf") return b.format === "pdf";
      return true;
    });
  }, [sourceBooks, filter]);

  const continueBook = useMemo(() => {
    if (filter !== "all" || collectionId || searchQuery.trim() || selectionMode) return null;
    return books.find((b) => b.lastReadAt !== null && !b.isRead) ?? books[0] ?? null;
  }, [books, filter, searchQuery, collectionId, selectionMode]);

  const toggleSelected = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  // Launches import in background so the UI never freezes on large PDFs/EPUBs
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
      const name = selected.split(/[/\\]/).pop() ?? null;
      await api.startImportBook(selected, name);
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="animate-view-enter flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line bg-app px-4 pb-3 pt-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <h1 className="font-editorial text-[28px] font-semibold tracking-tight text-fg">
              Biblioteca
            </h1>
          </div>

          <div className="flex items-center">
            <button
              type="button"
              onClick={onCycleTheme}
              className="btn-icon flex h-11 w-11 items-center justify-center rounded-full text-muted active:scale-95"
              aria-label="Cambiar tema (Papel, Sepia, OLED)"
              title={`Tema: ${theme === "light" ? "Papel" : theme === "sepia" ? "Sepia" : "OLED"}`}
            >
              {theme === "oled" ? (
                <Moon className="h-5 w-5" />
              ) : theme === "sepia" ? (
                <BookMarked className="h-5 w-5" />
              ) : (
                <Sun className="h-5 w-5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setLayout((l) => (l === "list" ? "grid" : "list"))}
              className="btn-icon flex h-11 w-11 items-center justify-center rounded-full text-muted active:scale-95"
              aria-label="Cambiar vista"
            >
              {layout === "list" ? (
                <LayoutGrid className="h-5 w-5" />
              ) : (
                <List className="h-5 w-5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              className="btn-icon flex h-11 w-11 items-center justify-center rounded-full text-brand active:scale-95"
              aria-label="Importar libro"
            >
              <Plus className="h-6 w-6" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 transition-colors focus-within:border-[var(--brand)]">
            <Search className="h-4 w-4 shrink-0 text-muted" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar texto dentro de tus libros…"
              className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="btn-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className="btn-soft relative flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-2xl text-fg"
            aria-label="Filtros"
            title="Filtros"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {(filter !== "all" || collectionId !== null) && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-brand"
              />
            )}
          </button>
        </div>
      </header>

      <main className={`flex-1 overflow-y-auto px-4 ${selectionMode ? "pb-44" : "pb-24"}`}>
        <div className="mx-auto max-w-2xl">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={(id) => onOpenBook(id)}
          />

          {(error || statusError) && (
            <div className="my-3 rounded-2xl border border-[var(--danger)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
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
                      className="w-full py-3.5 text-left transition-opacity active:opacity-75"
                    >
                      <p className="font-editorial text-sm font-semibold text-fg">
                        {hit.bookTitle}
                      </p>
                      <p className="text-[11px] text-muted">
                        Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-fg">
                        <SnippetText text={hit.snippet} />
                      </p>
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
                <section className="card-tactile mt-4 mb-3 rounded-3xl p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                      {continueBook.lastReadAt ? "Continuar leyendo" : "Listo para empezar"}
                    </span>
                    <button
                      type="button"
                      onClick={onGoProgress}
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-muted hover:text-fg"
                    >
                      <GoalRing
                        progress={statsSummary.goalProgress}
                        size={22}
                        strokeWidth={3}
                      />
                      <span className="tabular-nums">
                        {statsSummary.todayMinutes}/{statsSummary.dailyGoalMinutes}m hoy
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenBook(continueBook.id)}
                    className="flex w-full items-stretch gap-4 text-left transition-transform duration-150 active:scale-[0.99]"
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
                        <h2 className="font-editorial line-clamp-2 text-lg font-semibold leading-snug text-fg">
                          {continueBook.title}
                        </h2>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {continueBook.author || continueBook.format.toUpperCase()}
                        </p>
                      </div>

                      <div className="space-y-2.5">
                        <div className="space-y-1">
                          <div className="tabular-nums flex items-center justify-between text-[11px] text-muted">
                            <span>
                              Cap. {continueBook.currentChapter + 1} de{" "}
                              {continueBook.totalChapters}
                            </span>
                            <span className="uppercase">{continueBook.format}</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                            <div
                              className="h-full rounded-full bg-brand transition-all duration-300"
                              style={{
                                width: `${Math.max(2, Math.round(continueBook.progress * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand">
                          <span>Seguir leyendo</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                </section>
              )}

              <LibraryGrid
                books={filteredBooks}
                layout={layout}
                selectionMode={selectionMode}
                selectedIds={selectedIds}
                onOpen={(id) => onOpenBook(id)}
                onToggleFavorite={(id) => void toggleFavorite(id)}
                onRequestDelete={(book) => setMenuBook(book)}
                onLongPress={(book) => {
                  setSelectionMode(true);
                  setSelectedIds(new Set([book.id]));
                }}
                onToggleSelect={toggleSelected}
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
            <div className="flex gap-4">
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
                  {menuBook.series ? ` · ${menuBook.series}` : ""}
                </p>
                {menuBook.bookNote && (
                  <p className="line-clamp-3 pt-1 text-xs leading-relaxed text-muted">
                    {menuBook.bookNote}
                  </p>
                )}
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
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold"
            >
              <span>Abrir en el lector</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setEditBook(menuBook);
                  setMenuBook(null);
                }}
                className="btn-soft flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium"
              >
                <Pencil className="h-4 w-4" />
                <span>Editar ficha</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void api.setBookRead(menuBook.id, !menuBook.isRead).then(() => refresh());
                  setMenuBook(null);
                }}
                className="btn-soft flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium"
              >
                <Check className="h-4 w-4" />
                <span>{menuBook.isRead ? "Marcar como no leído" : "Marcar como leído"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set([menuBook.id]));
                  setCollectionSheet("assign");
                  setMenuBook(null);
                }}
                className="btn-soft flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium"
              >
                <FolderPlus className="h-4 w-4" />
                <span>Añadir a colección</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void toggleFavorite(menuBook.id);
                  setMenuBook(null);
                }}
                className="btn-soft flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium"
              >
                <Heart
                  className="h-4 w-4"
                  style={
                    menuBook.isFavorite
                      ? { color: "var(--favorite)", fill: "var(--favorite)" }
                      : undefined
                  }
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
                className="flex w-full items-center gap-3 rounded-2xl border border-[var(--danger)] px-4 py-3 text-left text-sm font-medium text-[var(--danger)] transition-transform active:scale-[0.98]"
              >
                <Trash2 className="h-4 w-4" />
                <span>Eliminar de la biblioteca</span>
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      <BookEditSheet
        book={editBook}
        onClose={() => setEditBook(null)}
        onSave={async (patch) => {
          if (!editBook) return;
          await api.updateBookMetadata(editBook.id, patch);
          await refresh();
        }}
        onChangeCover={async () => {
          if (!editBook) return;
          const selected = await open({
            multiple: false,
            filters: [{ name: "Imagen", extensions: ["png", "jpg", "jpeg", "webp"] }],
          });
          if (!selected || typeof selected !== "string") return;
          const updated = await api.updateBookCover(editBook.id, selected);
          setEditBook(updated);
          await refresh();
        }}
      />

      <CollectionSheet
        open={collectionSheet !== null}
        collections={collections}
        onClose={() => setCollectionSheet(null)}
        onCreate={async (name) => {
          await api.createCollection(name);
          await loadCollections();
        }}
        onPick={(collection) => {
          if (collectionSheet === "assign") {
            void api
              .addBooksToCollection(collection.id, Array.from(selectedIds))
              .then(() => loadCollections())
              .then(() => {
                setCollectionSheet(null);
                exitSelection();
              });
            return;
          }
          setCollectionId(collection.id);
          setCollectionSheet(null);
        }}
      />

      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros"
      >
        <div className="space-y-5 pb-2">
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Mostrar</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["all", "Todos"],
                  ["favorites", "Favoritos"],
                  ["read", "Leídos"],
                  ["epub", "EPUB"],
                  ["pdf", "PDF"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
                    filter === id
                      ? "border-transparent bg-accent"
                      : "border-line bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Colecciones</p>
            <div className="flex flex-wrap gap-2">
              {collections.map((collection) => (
                <button
                  key={collection.id}
                  type="button"
                  onClick={() =>
                    setCollectionId((cur) =>
                      cur === collection.id ? null : collection.id
                    )
                  }
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
                    collectionId === collection.id
                      ? "border-transparent bg-accent"
                      : "border-line bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {collection.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setFiltersOpen(false);
                  setCollectionSheet("manage");
                }}
                className="btn-soft flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Gestionar colecciones
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            {(filter !== "all" || collectionId !== null) && (
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setCollectionId(null);
                }}
                className="btn-soft flex-1 rounded-2xl py-2.5 text-xs font-semibold"
              >
                Restablecer
              </button>
            )}
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="btn-primary flex-1 rounded-2xl py-2.5 text-xs font-semibold"
            >
              Listo
            </button>
          </div>
        </div>
      </BottomSheet>

      {selectionMode && (
        <div className="fixed bottom-16 left-0 right-0 z-30 px-3 pb-2">
          <div className="mx-auto max-w-2xl rounded-[24px] border border-line bg-elevated p-3 shadow-[var(--card-shadow)]">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={exitSelection}
                className="btn-soft rounded-full px-3 py-1.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <p className="text-xs font-semibold text-fg">
                {selectedIds.size} seleccionado{selectedIds.size === 1 ? "" : "s"}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => setCollectionSheet("assign")}
                className="btn-soft flex flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold disabled:opacity-50"
              >
                <FolderPlus className="h-4 w-4 text-brand" />
                Colección
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => {
                  void api.setBooksRead(Array.from(selectedIds), true).then(() => {
                    void refresh();
                    exitSelection();
                  });
                }}
                className="btn-soft flex flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold disabled:opacity-50"
              >
                <Check className="h-4 w-4 text-brand" />
                Leído
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => {
                  void api.deleteBooks(Array.from(selectedIds)).then(() => {
                    void refresh();
                    exitSelection();
                  });
                }}
                className="flex flex-col items-center gap-1 rounded-2xl border border-[var(--danger)] py-2.5 text-[11px] font-semibold text-[var(--danger)] disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
