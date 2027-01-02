import { open } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "framer-motion";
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
import { ChapterBlocks } from "../components/home/ChapterBlocks";
import { ReadingEchoCard } from "../components/home/ReadingEchoCard";
import { StampStrip } from "../components/home/StampStrip";
import { AppMenuButton } from "../components/layout/AppMenu";
import { BottomSheet } from "../components/layout/BottomSheet";
import { BookCover } from "../components/library/BookCard";
import { BookEditSheet } from "../components/library/BookEditSheet";
import { CollectionSheet } from "../components/library/CollectionSheet";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { useLibrary } from "../hooks/useLibrary";
import type { useReadingStats } from "../hooks/useReadingStats";
import { api } from "../lib/ipc";
import { SnippetText } from "../lib/snippet";
import type { Highlight } from "../types/annotation";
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
  const [layout, setLayout] = useState<"shelf" | "list" | "grid">("shelf");
  const [searchOpen, setSearchOpen] = useState(false);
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
  const [echoHighlight, setEchoHighlight] = useState<Highlight | null>(null);
  const searchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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
    void api
      .listCollectionBooks(collectionId)
      .then(setCollectionBooks)
      .catch(() => {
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
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchOpen]);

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

  const isFiltering = filter !== "all" || collectionId !== null;

  const continueBook = useMemo(() => {
    if (isFiltering || searchQuery.trim() || selectionMode) return null;
    return books.find((b) => b.lastReadAt !== null && !b.isRead) ?? books[0] ?? null;
  }, [books, isFiltering, searchQuery, selectionMode]);

  const shelfBooks = useMemo(() => {
    if (!continueBook) return filteredBooks;
    return filteredBooks.filter((b) => b.id !== continueBook.id);
  }, [filteredBooks, continueBook]);

  useEffect(() => {
    if (!continueBook) {
      setEchoHighlight(null);
      return;
    }
    let cancelled = false;
    api
      .listBookAnnotations(continueBook.id)
      .then((res) => {
        if (cancelled) return;
        const latest = [...res.highlights].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
        setEchoHighlight(latest);
      })
      .catch(() => {
        if (!cancelled) setEchoHighlight(null);
      });
    return () => {
      cancelled = true;
    };
  }, [continueBook?.id, refreshToken]);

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

  const continuePct = continueBook ? Math.round(continueBook.progress * 100) : 0;

  return (
    <div className="animate-view-enter flex h-full flex-col bg-canvas text-ink">
      <header className="safe-top bg-canvas px-[var(--spacing-gutter)] pb-2 pt-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <h1 className="text-[22px] font-bold leading-none tracking-tight text-ink">
              Tomo
            </h1>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (searchOpen && searchQuery) setSearchQuery("");
                setSearchOpen((v) => !v);
              }}
              className={`btn-icon flex h-10 w-10 items-center justify-center rounded-full ${
                searchOpen || searchQuery ? "bg-surface text-terracotta" : "text-ink-muted"
              }`}
              aria-label="Buscar en tus libros"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={onCycleTheme}
              className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-ink-muted"
              aria-label="Cambiar tema (Papel, Sepia, Noche)"
              title={`Tema: ${theme === "light" ? "Papel" : theme === "sepia" ? "Sepia" : "Noche"}`}
            >
              {theme === "oled" ? (
                <Moon className="h-[18px] w-[18px]" />
              ) : theme === "sepia" ? (
                <BookMarked className="h-[18px] w-[18px]" />
              ) : (
                <Sun className="h-[18px] w-[18px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleImport()}
              className="flex h-10 items-center gap-1 rounded-full bg-terracotta-soft px-3.5 text-xs font-semibold text-terracotta transition-transform duration-100 active:scale-95"
              aria-label="Importar libro"
            >
              <Plus className="h-4 w-4" strokeWidth={2.4} />
              <span>Añadir</span>
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {(searchOpen || searchQuery || isFiltering) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="mx-auto max-w-2xl overflow-hidden"
            >
              <div className="mt-3 flex items-center gap-2 pb-1">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control)] border border-border bg-surface px-3.5 py-2.5 transition-colors focus-within:border-terracotta">
                  <Search className="h-4 w-4 shrink-0 text-ink-subtle" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar texto dentro de tus libros…"
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="btn-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-ink"
                      aria-label="Limpiar búsqueda"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setFiltersOpen(true)}
                  className="btn-soft relative flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink"
                  aria-label="Filtros"
                  title="Filtros"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  {isFiltering && (
                    <span
                      aria-hidden="true"
                      className="absolute right-2 top-2 h-2 w-2 rounded-full bg-terracotta"
                    />
                  )}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main
        className={`flex-1 overflow-y-auto px-[var(--spacing-gutter)] ${
          selectionMode ? "pb-48" : "pb-28"
        }`}
      >
        <div className="mx-auto max-w-2xl space-y-6 pt-2">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={(id) => onOpenBook(id)}
          />

          {(error || statusError) && (
            <div className="rounded-[var(--radius-control)] border border-rust bg-surface-raised px-3.5 py-2.5 text-xs text-rust">
              {statusError || error}
            </div>
          )}

          {searchQuery.trim() ? (
            searching ? (
              <p className="py-10 text-center text-xs text-ink-muted">Buscando…</p>
            ) : searchHits.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-muted">
                Sin coincidencias para “{searchQuery}”.
              </p>
            ) : (
              <ul className="divide-y divide-border">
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
                      <p className="text-sm font-semibold text-ink">
                        {hit.bookTitle}
                      </p>
                      <p className="text-[11px] text-ink-subtle">
                        Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink">
                        <SnippetText text={hit.snippet} />
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : loading ? (
            <p className="py-12 text-center text-xs text-ink-muted">Cargando tu mesa…</p>
          ) : (
            <>
              {!selectionMode && !isFiltering && (
                <section aria-label="Sellos de lectura de la semana">
                  <StampStrip summary={statsSummary} onOpenProgress={onGoProgress} />
                </section>
              )}

              {continueBook && books.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">
                      En tu mesa
                    </h2>
                    <span className="tabular-nums text-[11px] font-medium uppercase text-ink-subtle">
                      {continueBook.format}
                    </span>
                  </div>

                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 320, damping: 28 }}
                    className="relative overflow-hidden rounded-[var(--radius-sheet)] border border-border bg-surface-raised p-4 shadow-[var(--shadow-sheet)]"
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-5 top-0 h-7 w-5 rounded-b-[4px] bg-terracotta"
                      style={{
                        clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 76%, 0 100%)",
                      }}
                    />

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenBook(continueBook.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenBook(continueBook.id);
                        }
                      }}
                      className="flex cursor-pointer items-stretch gap-4 pr-6 text-left"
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
                          <h3 className="line-clamp-2 text-[18px] font-bold leading-snug tracking-tight text-ink">
                            {continueBook.title}
                          </h3>
                          <p className="mt-1 truncate text-xs font-medium text-ink-muted">
                            {continueBook.author || "Autor desconocido"}
                          </p>
                        </div>

                        <div className="space-y-1 pt-2">
                          <p className="tabular-nums text-xs font-medium text-ink-subtle">
                            Cap. {continueBook.currentChapter + 1} de{" "}
                            {Math.max(1, continueBook.totalChapters)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-2">
                      <ChapterBlocks
                        totalChapters={continueBook.totalChapters}
                        currentChapter={continueBook.currentChapter}
                        progress={continueBook.progress}
                      />
                      <div className="tabular-nums flex items-center justify-between text-xs text-ink-subtle">
                        <span className="font-semibold text-ink-muted">
                          {continuePct}% leído
                        </span>
                        <span>
                          {continueBook.lastReadAt ? "Listo donde lo dejaste" : "Sin empezar"}
                        </span>
                      </div>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.975 }}
                      transition={{ duration: 0.09 }}
                      onClick={() => onOpenBook(continueBook.id)}
                      className="btn-primary mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
                    >
                      <span>
                        {continueBook.lastReadAt ? "Continuar lectura" : "Empezar a leer"}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </motion.button>
                  </motion.div>
                </section>
              )}

              {continueBook && echoHighlight && (
                <section aria-label="Cita guardada reciente">
                  <ReadingEchoCard
                    book={continueBook}
                    highlight={echoHighlight}
                    onJump={() =>
                      onOpenBook(continueBook.id, {
                        chapterIndex: echoHighlight.chapterIndex,
                        charOffset: echoHighlight.startOffset,
                      })
                    }
                  />
                </section>
              )}

              {books.length === 0 ? (
                <LibraryGrid
                  books={[]}
                  layout="list"
                  onOpen={(id) => onOpenBook(id)}
                  onToggleFavorite={(id) => void toggleFavorite(id)}
                  onRequestDelete={(book) => setMenuBook(book)}
                  onImport={() => void handleImport()}
                  onGoExplore={onGoExplore}
                />
              ) : (
                <section className="space-y-3">
                  <div className="flex items-center justify-between px-0.5">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">
                        {isFiltering ? "Resultados" : "Estante"}
                      </h2>
                      <span className="tabular-nums text-xs text-ink-subtle">
                        {filteredBooks.length}{" "}
                        {filteredBooks.length === 1 ? "libro" : "libros"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setFiltersOpen(true)}
                        className={`btn-icon flex h-8 w-8 items-center justify-center rounded-full ${
                          isFiltering ? "bg-terracotta-soft text-terracotta" : "text-ink-muted"
                        }`}
                        aria-label="Filtrar estante"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLayout((l) =>
                            l === "shelf" ? "grid" : l === "grid" ? "list" : "shelf"
                          )
                        }
                        className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-ink-muted"
                        aria-label="Cambiar vista del estante"
                        title="Cambiar vista"
                      >
                        {layout === "list" ? (
                          <LayoutGrid className="h-4 w-4" />
                        ) : (
                          <List className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {layout === "shelf" && !isFiltering && !selectionMode ? (
                    shelfBooks.length > 0 ? (
                      <div className="no-scrollbar -mx-[var(--spacing-gutter)] flex gap-3.5 overflow-x-auto px-[var(--spacing-gutter)] pb-2">
                        {shelfBooks.map((book) => {
                          const pct = Math.round(book.progress * 100);
                          return (
                            <motion.div
                              key={book.id}
                              whileTap={{ scale: 0.96 }}
                              transition={{ duration: 0.09 }}
                              className="w-28 shrink-0"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenBook(book.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setMenuBook(book);
                                }}
                                className="w-full text-left"
                              >
                                <div className="relative">
                                  <BookCover
                                    title={book.title}
                                    author={book.author}
                                    format={book.format}
                                    coverPath={book.coverPath}
                                    size="shelf"
                                  />
                                  {book.isRead ? (
                                    <span className="absolute left-1.5 top-1.5 rounded-full bg-sage px-1.5 py-0.5 text-[9px] font-semibold text-on-terracotta">
                                      Leído
                                    </span>
                                  ) : pct > 0 ? (
                                    <span className="tabular-nums absolute bottom-1.5 right-1.5 rounded-full bg-ink/80 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                                      {pct}%
                                    </span>
                                  ) : null}
                                </div>

                                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface-sunken">
                                  <div
                                    className={`h-full rounded-full ${
                                      book.isRead ? "bg-sage" : "bg-terracotta"
                                    }`}
                                    style={{ width: `${Math.max(pct, 0)}%` }}
                                  />
                                </div>

                                <p className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
                                  {book.title}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                                  {book.author || book.format.toUpperCase()}
                                </p>
                              </button>
                            </motion.div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-[var(--radius-card)] border border-dashed border-border-strong bg-surface/50 px-4 py-5 text-center">
                        <p className="text-xs text-ink-muted">
                          Añade más EPUB, PDF o DOCX para llenar tu estante.
                        </p>
                      </div>
                    )
                  ) : (
                    <LibraryGrid
                      books={filteredBooks}
                      layout={layout === "grid" ? "grid" : "list"}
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
                  )}
                </section>
              )}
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
                <h3 className="line-clamp-2 text-base font-bold leading-snug text-ink">
                  {menuBook.title}
                </h3>
                <p className="truncate text-xs text-ink-muted">
                  {menuBook.author || "Autor desconocido"}
                  {menuBook.series ? ` · ${menuBook.series}` : ""}
                </p>
                {menuBook.bookNote && (
                  <p className="line-clamp-3 pt-1 text-xs leading-relaxed text-ink-muted">
                    {menuBook.bookNote}
                  </p>
                )}
                <p className="tabular-nums pt-1 text-[11px] uppercase tracking-wide text-ink-subtle">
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
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold"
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
                className="btn-soft flex w-full items-center gap-3 rounded-[var(--radius-control)] px-4 py-3 text-left text-sm font-medium"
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
                className="btn-soft flex w-full items-center gap-3 rounded-[var(--radius-control)] px-4 py-3 text-left text-sm font-medium"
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
                className="btn-soft flex w-full items-center gap-3 rounded-[var(--radius-control)] px-4 py-3 text-left text-sm font-medium"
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
                className="btn-soft flex w-full items-center gap-3 rounded-[var(--radius-control)] px-4 py-3 text-left text-sm font-medium"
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
                className="flex w-full items-center gap-3 rounded-[var(--radius-control)] border border-rust px-4 py-3 text-left text-sm font-medium text-rust transition-transform active:scale-[0.98]"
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
            <p className="text-xs font-medium text-ink-muted">Mostrar</p>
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
                      ? "border-transparent bg-ink text-surface-raised"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-muted">Colecciones</p>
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
                      ? "border-transparent bg-ink text-surface-raised"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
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
            {isFiltering && (
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setCollectionId(null);
                }}
                className="btn-soft flex-1 rounded-full py-2.5 text-xs font-semibold"
              >
                Restablecer
              </button>
            )}
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="btn-primary flex-1 rounded-full py-2.5 text-xs font-semibold"
            >
              Listo
            </button>
          </div>
        </div>
      </BottomSheet>

      {selectionMode && (
        <div className="fixed bottom-20 left-0 right-0 z-30 px-4 pb-2">
          <div className="mx-auto max-w-2xl rounded-[var(--radius-sheet)] border border-border bg-surface-raised p-3 shadow-[var(--shadow-pill)]">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={exitSelection}
                className="btn-soft rounded-full px-3 py-1.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <p className="tabular-nums text-xs font-semibold text-ink">
                {selectedIds.size} seleccionado{selectedIds.size === 1 ? "" : "s"}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => setCollectionSheet("assign")}
                className="btn-soft flex flex-col items-center gap-1 rounded-[var(--radius-control)] py-2.5 text-[11px] font-semibold disabled:opacity-50"
              >
                <FolderPlus className="h-4 w-4 text-terracotta" />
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
                className="btn-soft flex flex-col items-center gap-1 rounded-[var(--radius-control)] py-2.5 text-[11px] font-semibold disabled:opacity-50"
              >
                <Check className="h-4 w-4 text-sage" />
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
                className="flex flex-col items-center gap-1 rounded-[var(--radius-control)] border border-rust py-2.5 text-[11px] font-semibold text-rust disabled:opacity-50"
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
