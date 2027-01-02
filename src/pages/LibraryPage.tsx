import { open } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpDown,
  BookMarked,
  Check,
  ChevronRight,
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
import { StampStrip } from "../components/home/StampStrip";
import { AppMenuButton } from "../components/layout/AppMenu";
import { BottomSheet } from "../components/layout/BottomSheet";
import { BookCover } from "../components/library/BookCard";
import { BookEditSheet } from "../components/library/BookEditSheet";
import { CollectionsView } from "../components/library/CollectionsView";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import {
  ConfirmDeleteModal,
  StatusFeedbackModal,
} from "../components/ui/FeedbackModal";
import { useLibrary } from "../hooks/useLibrary";
import type { useReadingStats } from "../hooks/useReadingStats";
import { useScrollDirection } from "../hooks/useScrollDirection";
import { haptic } from "../lib/haptics";
import { api } from "../lib/ipc";
import { SnippetText } from "../lib/snippet";
import type { BookSummary, Collection, SearchHit } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";
import type { ReaderTheme } from "../types/settings";

type LibraryFilter = "all" | "favorites" | "read" | "epub" | "pdf";
type LibrarySort = "recent" | "title" | "progress";
type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface LibraryPageProps {
  downloads: DownloadProgressEvent[];
  refreshToken: number;
  theme: ReaderTheme;
  statsSummary: StatsSummary;
  reselectNonce?: number;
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

const SORT_LABELS: Record<LibrarySort, string> = {
  recent: "Recientes",
  title: "Título",
  progress: "Progreso",
};

const BOOK_FILE_NAME = /\.(epub|pdf|docx|md|markdown|txt)$/i;

function pickerFileName(selected: string): string | null {
  const last = selected.split(/[/\\]/).pop() ?? "";
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    decoded = last;
  }
  const name = decoded.split(":").pop() ?? decoded;
  return BOOK_FILE_NAME.test(name) ? name : null;
}

export function LibraryPage({
  downloads,
  refreshToken,
  theme,
  statsSummary,
  reselectNonce = 0,
  onCycleTheme,
  onDismissDownload,
  onOpenBook,
  onGoExplore,
  onGoProgress,
  onBooksLoaded,
  onOpenMenu,
}: LibraryPageProps) {
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [sortBy, setSortBy] = useState<LibrarySort>("recent");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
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

  // Modales de confirmación y feedback
  const [pendingDelete, setPendingDelete] = useState<{
    ids: string[];
    label: string;
  } | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<{
    variant: "added" | "removed";
    title: string;
    description: string;
    bookId?: string | null;
  } | null>(null);

  const seenReadyDownloadsRef = useRef<Set<string>>(new Set());
  const searchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const { scrolled, scrollingDown } = useScrollDirection(mainScrollRef);

  useEffect(() => {
    if (reselectNonce > 0) {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [reselectNonce]);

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

  // Mostrar modal "Añadido" cuando un libro subido o descargado termina correctamente
  useEffect(() => {
    for (const d of downloads) {
      if (
        d.stage === "ready" &&
        d.bookId &&
        !seenReadyDownloadsRef.current.has(d.downloadId)
      ) {
        seenReadyDownloadsRef.current.add(d.downloadId);
        haptic("success");
        setFeedbackModal({
          variant: "added",
          title: "Añadido",
          description: `“${d.title}” se añadió correctamente a tu biblioteca.`,
          bookId: d.bookId,
        });
        onDismissDownload(d.downloadId);
        break;
      }
    }
  }, [downloads, onDismissDownload]);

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

  const smartCounts = useMemo(
    () => ({
      all: books.length,
      favorites: books.filter((b) => b.isFavorite).length,
      read: books.filter((b) => b.isRead).length,
      epub: books.filter((b) => b.format === "epub").length,
      pdf: books.filter((b) => b.format === "pdf").length,
    }),
    [books]
  );

  const sourceBooks = collectionBooks ?? books;

  const filteredBooks = useMemo(() => {
    const list = sourceBooks.filter((b) => {
      if (filter === "favorites") return b.isFavorite;
      if (filter === "read") return b.isRead;
      if (filter === "epub") return b.format === "epub";
      if (filter === "pdf") return b.format === "pdf";
      return true;
    });

    if (sortBy === "title") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === "progress") {
      return [...list].sort((a, b) => b.progress - a.progress);
    }
    return [...list].sort(
      (a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)
    );
  }, [sourceBooks, filter, sortBy]);

  const isFiltering = filter !== "all" || collectionId !== null;
  const activeCollection = collections.find((c) => c.id === collectionId) ?? null;

  const continueBook = useMemo(() => {
    if (isFiltering || searchQuery.trim() || selectionMode) return null;
    return books.find((b) => b.lastReadAt !== null && !b.isRead) ?? books[0] ?? null;
  }, [books, isFiltering, searchQuery, selectionMode]);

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

  const cycleSort = () => {
    const order: LibrarySort[] = ["recent", "title", "progress"];
    setSortBy((cur) => order[(order.indexOf(cur) + 1) % order.length]);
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
      await api.startImportBook(selected, pickerFileName(selected));
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    }
  };

  const executeConfirmedDelete = async () => {
    if (!pendingDelete) return;
    const { ids, label } = pendingDelete;
    setPendingDelete(null);

    if (ids.length === 1) {
      await deleteBook(ids[0]);
    } else {
      await api.deleteBooks(ids);
      await refresh();
      exitSelection();
    }

    setFeedbackModal({
      variant: "removed",
      title: "Eliminado",
      description:
        ids.length === 1
          ? `“${label}” se eliminó de tu biblioteca.`
          : `Se eliminaron ${ids.length} libros de tu biblioteca.`,
    });
    haptic("warning");
  };

  const continuePct = continueBook ? Math.round(continueBook.progress * 100) : 0;

  return (
    <div className="relative flex h-full flex-col bg-canvas text-ink">
      <header
        className={`safe-top border-b bg-canvas px-4 pb-2 pt-3 transition-colors duration-200 ${
          scrolled ? "border-border" : "border-transparent"
        }`}
      >
        <div className="mx-auto flex h-10 max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <h1 className="text-[24px] font-bold leading-none tracking-tight text-ink">
              Biblioteca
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
                searchOpen || searchQuery ? "bg-surface text-brand" : "text-ink-muted"
              }`}
              aria-label="Buscar en tus libros"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={onCycleTheme}
              className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-ink-muted"
              aria-label="Cambiar tema (Claro, Sepia, Oscuro)"
            >
              {theme === "oled" ? (
                <Moon className="h-[18px] w-[18px]" />
              ) : theme === "sepia" ? (
                <BookMarked className="h-[18px] w-[18px]" />
              ) : (
                <Sun className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {(searchOpen || searchQuery) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="mx-auto max-w-2xl overflow-hidden"
            >
              <div className="mt-3 flex items-center gap-2 pb-1">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface-raised px-3.5 py-2.5 transition-colors focus-within:border-brand">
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
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main
        ref={mainScrollRef}
        className={`animate-view-enter flex-1 overflow-y-auto px-4 ${
          selectionMode ? "pb-48" : "pb-28"
        }`}
      >
        <div className="mx-auto max-w-2xl space-y-4 pt-1">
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
            <p className="py-12 text-center text-xs text-ink-muted">
              Cargando biblioteca…
            </p>
          ) : (
            <>
              {/* Fila de Colecciones */}
              <button
                type="button"
                onClick={() => setCollectionSheet("manage")}
                className="flex w-full items-center justify-between border-b border-border py-2.5 text-left transition-opacity active:opacity-70"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {activeCollection
                      ? activeCollection.name
                      : filter !== "all"
                      ? filter === "favorites"
                        ? "Favoritos"
                        : filter === "read"
                        ? "Terminados"
                        : filter.toUpperCase()
                      : "Colecciones"}
                  </span>
                  {isFiltering ? (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollectionId(null);
                        setFilter("all");
                      }}
                      className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand"
                    >
                      Ver todo
                    </span>
                  ) : collections.length > 0 ? (
                    <span className="tabular-nums text-xs text-ink-subtle">
                      {collections.length}
                    </span>
                  ) : null}
                </div>
                <ChevronRight className="h-4 w-4 text-ink-subtle" />
              </button>

              {/* Indicador semanal */}
              {!selectionMode && !isFiltering && (
                <section aria-label="Sellos de lectura de la semana">
                  <StampStrip summary={statsSummary} onOpenProgress={onGoProgress} />
                </section>
              )}

              {/* Último libro leído */}
              {continueBook && books.length > 0 && (
                <section>
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 320, damping: 28 }}
                    className="relative overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-raised p-4"
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-4 top-0 h-6 w-4 rounded-b-[3px] bg-brand"
                      style={{
                        clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 75%, 0 100%)",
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
                      className="flex cursor-pointer items-stretch gap-3.5 pr-5 text-left"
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
                          <h3 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight text-ink">
                            {continueBook.title}
                          </h3>
                          <p className="mt-0.5 truncate text-xs font-medium text-ink-muted">
                            {continueBook.author || "Autor desconocido"}
                          </p>
                        </div>

                        <p className="tabular-nums text-xs font-medium text-ink-subtle">
                          Cap. {continueBook.currentChapter + 1} de{" "}
                          {Math.max(1, continueBook.totalChapters)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3.5 space-y-1.5">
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
                      className="btn-primary mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
                    >
                      <span>
                        {continueBook.lastReadAt ? "Continuar lectura" : "Empezar a leer"}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </motion.button>
                  </motion.div>
                </section>
              )}

              {/* Ordenar + Filtros + Vista */}
              {books.length > 0 && (
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={cycleSort}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted active:opacity-70"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 text-ink-subtle" />
                    <span>
                      Ordenar:{" "}
                      <strong className="font-semibold text-brand">
                        {SORT_LABELS[sortBy]}
                      </strong>
                    </span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setFiltersOpen(true)}
                      className={`btn-icon relative flex h-8 w-8 items-center justify-center rounded-full ${
                        isFiltering ? "bg-brand-soft text-brand" : "text-ink-muted"
                      }`}
                      aria-label="Filtros"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {isFiltering && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayout((l) => (l === "grid" ? "list" : "grid"))}
                      className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-ink-muted"
                      aria-label="Cambiar vista"
                    >
                      {layout === "grid" ? (
                        <List className="h-4 w-4" />
                      ) : (
                        <LayoutGrid className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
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
                  haptic("medium");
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

      {/* Botón flotante (+) inteligente en esquina inferior DERECHA (se oculta al bajar) */}
      {!selectionMode && (
        <motion.button
          type="button"
          initial={false}
          animate={{
            y: scrollingDown ? 88 : 0,
            opacity: scrollingDown ? 0 : 1,
            scale: scrollingDown ? 0.85 : 1,
          }}
          transition={{ type: "spring", stiffness: 360, damping: 28 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => {
            haptic("light");
            void handleImport();
          }}
          aria-label="Añadir libro"
          style={{ pointerEvents: scrollingDown ? "none" : "auto" }}
          className="fixed bottom-[72px] right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-brand text-brand-fg shadow-[var(--shadow-pill)] safe-bottom"
        >
          <Plus className="h-6 w-6" strokeWidth={2.3} />
        </motion.button>
      )}

      {/* Detalles del libro */}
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
                  const target = menuBook;
                  setMenuBook(null);
                  setPendingDelete({ ids: [target.id], label: target.title });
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

      {/* Vista completa de Colecciones con iconos personalizables */}
      <CollectionsView
        open={collectionSheet !== null}
        mode={collectionSheet ?? "manage"}
        collections={collections}
        counts={smartCounts}
        onClose={() => setCollectionSheet(null)}
        onCreate={async (name) => {
          const created = await api.createCollection(name);
          await loadCollections();
          return created;
        }}
        onRename={async (id, name) => {
          await api.renameCollection(id, name);
          await loadCollections();
        }}
        onDelete={async (id) => {
          await api.deleteCollection(id);
          if (collectionId === id) setCollectionId(null);
          await loadCollections();
          setFeedbackModal({
            variant: "removed",
            title: "Eliminado",
            description: "La colección se eliminó correctamente.",
          });
        }}
        onSelectSmartFilter={(smart) => {
          setCollectionId(null);
          setFilter(smart);
        }}
        onSelectCollection={(collection) => {
          if (collectionSheet === "assign") {
            const count = selectedIds.size;
            void api
              .addBooksToCollection(collection.id, Array.from(selectedIds))
              .then(() => loadCollections())
              .then(() => {
                setCollectionSheet(null);
                exitSelection();
                setFeedbackModal({
                  variant: "added",
                  title: "Añadido",
                  description:
                    count === 1
                      ? `El libro se añadió a “${collection.name}”.`
                      : `Se añadieron ${count} libros a “${collection.name}”.`,
                });
              });
            return;
          }
          setFilter("all");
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
                      ? "border-transparent bg-brand text-brand-fg"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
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
        <div className="fixed bottom-16 left-0 right-0 z-30 px-4 pb-2">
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
                className="btn-soft flex flex-col items-center gap-1 rounded-[var(--radius-control)] py-2.5 text-[11px] font-semibold disabled:opacity-50"
              >
                <Check className="h-4 w-4 text-brand" />
                Leído
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => {
                  const ids = Array.from(selectedIds);
                  setPendingDelete({
                    ids,
                    label:
                      ids.length === 1
                        ? books.find((b) => b.id === ids[0])?.title ?? "este libro"
                        : `${ids.length} libros`,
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

      {/* Modal de confirmación para eliminar */}
      <ConfirmDeleteModal
        open={pendingDelete !== null}
        title={
          pendingDelete && pendingDelete.ids.length > 1
            ? `¿Eliminar ${pendingDelete.ids.length} libros?`
            : "¿Eliminar de la biblioteca?"
        }
        description={
          pendingDelete
            ? pendingDelete.ids.length > 1
              ? "Estos libros se eliminarán de tu biblioteca."
              : `“${pendingDelete.label}” se eliminará de tu biblioteca.`
            : ""
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void executeConfirmedDelete()}
      />

      {/* Modales de confirmación: Añadido / Eliminado */}
      <StatusFeedbackModal
        open={feedbackModal !== null}
        variant={feedbackModal?.variant ?? "added"}
        title={feedbackModal?.title ?? ""}
        description={feedbackModal?.description ?? ""}
        actionLabel={feedbackModal?.bookId ? "Abrir libro" : undefined}
        onAction={
          feedbackModal?.bookId
            ? () => onOpenBook(feedbackModal.bookId!)
            : undefined
        }
        onClose={() => setFeedbackModal(null)}
      />
    </div>
  );
}
