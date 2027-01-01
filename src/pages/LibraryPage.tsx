import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  BookMarked,
  Flame,
  Heart,
  LayoutGrid,
  List,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BottomSheet } from "../components/layout/BottomSheet";
import { BookCover } from "../components/library/BookCard";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { GoalRing } from "../components/progress/GoalRing";
import { useLibrary } from "../hooks/useLibrary";
import type { useReadingStats } from "../hooks/useReadingStats";
import { api } from "../lib/ipc";
import { SnippetText } from "../lib/snippet";
import type { BookSummary, SearchHit } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";
import type { ReaderTheme } from "../types/settings";

type LibraryFilter = "all" | "favorites" | "epub" | "pdf";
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
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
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
}: LibraryPageProps) {
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [menuBook, setMenuBook] = useState<BookSummary | null>(null);
  const searchSeqRef = useRef(0);

  const { books, loading, error, refresh, toggleFavorite, deleteBook } =
    useLibrary(false);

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
      <header className="safe-top border-b border-line bg-app/95 px-4 pb-3 pt-4 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">
              {getGreeting()}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-fg">Tomo</h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onGoProgress}
              className="bg-streak-soft flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-bold transition-transform active:scale-95"
              aria-label="Ver racha de lectura"
            >
              <Flame className="h-3.5 w-3.5" />
              <span className="tabular-nums">{statsSummary.streak}</span>
            </button>
            <button
              type="button"
              onClick={onCycleTheme}
              className="btn-soft flex h-9 w-9 items-center justify-center rounded-full"
              aria-label="Cambiar tema (Papel, Sepia, OLED)"
              title={`Tema: ${theme === "light" ? "Papel" : theme === "sepia" ? "Sepia" : "OLED"}`}
            >
              {theme === "oled" ? (
                <Moon className="h-4 w-4 text-brand" />
              ) : theme === "sepia" ? (
                <BookMarked className="h-4 w-4 text-brand" />
              ) : (
                <Sun className="h-4 w-4 text-brand" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setLayout((l) => (l === "list" ? "grid" : "list"))}
              className="btn-soft flex h-9 w-9 items-center justify-center rounded-full"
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
              onClick={() => void handleImport()}
              className="btn-primary flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
            >
              <Plus className="h-4 w-4" />
              <span>Importar</span>
            </button>
          </div>
        </div>

        <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 transition-colors focus-within:border-[var(--brand)]">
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
                className={`shrink-0 rounded-full border px-3.5 py-1 text-xs font-medium transition-all duration-150 active:scale-95 ${
                  filter === id
                    ? "border-transparent bg-accent"
                    : "border-line bg-surface text-muted hover:text-fg"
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
                        <h2 className="font-editorial line-clamp-2 text-lg font-bold leading-snug text-fg">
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
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold"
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
    </div>
  );
}
