import {
  ArrowLeft,
  ChevronRight,
  Globe,
  Loader2,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/ipc";
import type {
  DownloadProgressEvent,
  GutendexSearchResult,
  OpdsCatalog,
  OpdsFeedResult,
  RemoteBook,
} from "../../types/catalog";
import { BookCover } from "../library/BookCard";
import { DownloadBanner } from "../library/DownloadBanner";
import { OpdsManagerSheet } from "./OpdsManagerSheet";
import { RemoteBookDetailSheet } from "./RemoteBookDetailSheet";
import { RemoteBookRow } from "./RemoteBookRow";

type ExploreSource = "all" | "gutendex" | "openlibrary" | "opds";
type LanguageFilter = "all" | "es" | "en" | "fr" | "pt";

const LANGUAGES: Array<{ id: LanguageFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "es", label: "Español" },
  { id: "en", label: "Inglés" },
  { id: "fr", label: "Francés" },
  { id: "pt", label: "Portugués" },
];

const QUICK_TOPICS = [
  { label: "Populares", query: "" },
  { label: "Clásicos", query: "classics" },
  { label: "Ciencia Ficción", query: "science fiction" },
  { label: "Filosofía", query: "philosophy" },
  { label: "Historia", query: "history" },
  { label: "Aventura", query: "adventure" },
  { label: "Misterio", query: "sherlock" },
];

const BUILTIN_OPDS_PRESETS = [
  {
    name: "Standard Ebooks",
    subtitle: "Ediciones cuidadas de dominio público (EPUB)",
    url: "https://standardebooks.org/feeds/opds",
  },
];

// In-memory LRU cache so switching tabs/languages or repeating queries is instant
const searchCache = new Map<string, GutendexSearchResult>();

function cacheGet(key: string): GutendexSearchResult | undefined {
  const hit = searchCache.get(key);
  if (hit) {
    searchCache.delete(key);
    searchCache.set(key, hit);
  }
  return hit;
}

function cacheSet(key: string, val: GutendexSearchResult) {
  if (searchCache.has(key)) searchCache.delete(key);
  searchCache.set(key, val);
  while (searchCache.size > 40) {
    const oldest = searchCache.keys().next().value;
    if (oldest !== undefined) searchCache.delete(oldest);
  }
}

interface ExploreViewProps {
  downloads: DownloadProgressEvent[];
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
}

export function ExploreView({
  downloads,
  onDownload,
  onDismissDownload,
  onOpenBook,
}: ExploreViewProps) {
  const [source, setSource] = useState<ExploreSource>("all");
  const [language, setLanguage] = useState<LanguageFilter>("es");
  const [query, setQuery] = useState("");
  const [books, setBooks] = useState<RemoteBook[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedBook, setSelectedBook] = useState<RemoteBook | null>(null);
  const [catalogs, setCatalogs] = useState<OpdsCatalog[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeedResult | null>(null);
  const [opdsHistory, setOpdsHistory] = useState<string[]>([]);

  const reqSeqRef = useRef(0);

  const loadCatalogs = useCallback(async () => {
    try {
      setCatalogs(await api.listOpdsCatalogs());
    } catch {
      // Ignore outside Tauri
    }
  }, []);

  useEffect(() => {
    void loadCatalogs();
  }, [loadCatalogs]);

  const executeSearch = useCallback(
    async (
      src: ExploreSource,
      q: string,
      lang: LanguageFilter,
      p: number,
      append: boolean
    ) => {
      if (src === "opds") return;
      const trimmed = q.trim();
      const langParam = lang === "all" ? null : lang;
      const key = `${src}|${lang}|${trimmed.toLowerCase()}|${p}`;

      const cached = cacheGet(key);
      if (cached) {
        setBooks((prev) => (append ? [...prev, ...cached.results] : cached.results));
        setHasNext(cached.hasNext);
        setPage(p);
        setError(null);
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      const seq = ++reqSeqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res =
          src === "all"
            ? await api.searchRemoteBooks(trimmed, p, langParam)
            : src === "gutendex"
            ? await api.searchGutendex(trimmed, p, langParam)
            : await api.searchOpenLibrary(trimmed, p, langParam);

        if (seq !== reqSeqRef.current) return; // Ignore stale response
        cacheSet(key, res);
        setBooks((prev) => (append ? [...prev, ...res.results] : res.results));
        setHasNext(res.hasNext);
        setPage(p);
      } catch (e) {
        if (seq !== reqSeqRef.current) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  // Fluid live debounced search whenever source, language, or query changes
  useEffect(() => {
    if (source === "opds") return;
    const delay = query.trim().length > 0 ? 380 : 0;
    const timer = window.setTimeout(() => {
      void executeSearch(source, query, language, 1, false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [source, language, query, executeSearch]);

  const openOpdsFeed = useCallback(async (url: string, pushHistory = true) => {
    setSource("opds");
    setLoading(true);
    setError(null);
    try {
      const feed = await api.fetchOpdsFeed(url);
      setOpdsFeed(feed);
      if (pushHistory) {
        setOpdsHistory((prev) => [...prev, url]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const getDownloadForBook = (book: RemoteBook) =>
    downloads.find((d) => d.title === book.title);

  const featuredShelf =
    source !== "opds" && !query.trim() && books.length >= 4
      ? books.slice(0, 6)
      : [];

  return (
    <div className="animate-view-enter flex h-full flex-col bg-app text-fg">
      <header className="safe-top relative border-b border-line bg-app/95 px-4 pb-3 pt-4 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div>
            <h1 className="font-editorial text-2xl font-bold tracking-tight">
              Explorar
            </h1>
            <p className="text-[11px] text-muted">
              Catálogos gratuitos listos para leer offline
            </p>
          </div>
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>OPDS</span>
          </button>
        </div>

        {/* Source selector */}
        <div className="no-scrollbar mx-auto mt-3 flex max-w-2xl gap-1.5 overflow-x-auto">
          {(
            [
              ["all", "Todas"],
              ["gutendex", "Gutenberg"],
              ["openlibrary", "Open Library"],
              ["opds", "OPDS"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSource(id)}
              className={`shrink-0 rounded-full border px-3.5 py-1 text-xs font-medium transition-colors ${
                source === id
                  ? "bg-accent border-transparent"
                  : "border-line bg-surface text-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {source !== "opds" && (
          <>
            {/* Search bar: type="text" prevents duplicate native blue X */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSearch(source, query, language, 1, false);
              }}
              className="mx-auto mt-2.5 flex max-w-2xl items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 transition-colors focus-within:border-[var(--brand)]"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-muted" />
              )}
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar título, autor o género…"
                className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-app hover:text-fg"
                  aria-label="Limpiar búsqueda"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {/* Language filter + quick topics */}
            <div className="no-scrollbar mx-auto mt-2.5 flex max-w-2xl items-center gap-1.5 overflow-x-auto">
              <span className="flex shrink-0 items-center gap-1 pr-1 text-[11px] font-medium text-muted">
                <Globe className="h-3 w-3" />
              </span>
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setLanguage(lang.id)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all duration-150 active:scale-95 ${
                    language === lang.id
                      ? "border-transparent bg-brand"
                      : "border-line bg-app text-muted hover:text-fg"
                  }`}
                >
                  {lang.label}
                </button>
              ))}
              <span className="mx-1 h-4 w-px shrink-0 bg-[var(--border)]" />
              {QUICK_TOPICS.map((topic) => (
                <button
                  key={topic.label}
                  type="button"
                  onClick={() => setQuery(topic.query)}
                  className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] transition-colors ${
                    query.trim().toLowerCase() === topic.query
                      ? "border-[var(--fg)] text-fg"
                      : "border-line bg-app text-muted hover:text-fg"
                  }`}
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Clear indeterminate progress bar whenever a search is in flight */}
        {loading && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 overflow-hidden bg-surface">
            <div className="animate-loading-bar h-full w-2/5 bg-brand" />
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={onOpenBook}
          />

          {error && (
            <div className="my-3 rounded-xl border border-[var(--danger)] px-3 py-2.5 text-xs text-[var(--danger)]">
              {error}
            </div>
          )}

          {loading && books.length > 0 && source !== "opds" && (
            <p className="pt-2.5 text-[11px] font-medium text-muted">
              Buscando “{query.trim() || "libros"}”…
            </p>
          )}

          {loading && books.length === 0 && !opdsFeed ? (
            <div className="space-y-3 py-4">
              <p className="text-xs text-muted">
                Buscando en{" "}
                {source === "all"
                  ? "Project Gutenberg y Open Library"
                  : source === "gutendex"
                  ? "Project Gutenberg"
                  : "Open Library"}
                …
              </p>
              {Array.from({ length: 5 }, (_, i) => (
                <div
                  key={i}
                  className="flex animate-pulse items-center gap-3.5 border-b border-line py-3.5"
                >
                  <div className="h-24 w-16 rounded-md bg-surface" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/4 rounded bg-surface" />
                    <div className="h-3 w-1/2 rounded bg-surface" />
                    <div className="h-3 w-1/3 rounded bg-surface" />
                  </div>
                </div>
              ))}
            </div>
          ) : source !== "opds" ? (
            <>
              {books.length === 0 ? (
                <div className="py-14 text-center">
                  <p className="font-editorial text-base font-semibold text-fg">
                    Sin resultados
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    No encontramos libros para “{query}” en{" "}
                    {LANGUAGES.find((l) => l.id === language)?.label}. Prueba
                    cambiando el idioma a “Todos”.
                  </p>
                </div>
              ) : (
                <div
                  className={`transition-opacity ${
                    loading ? "opacity-55" : "opacity-100"
                  }`}
                >
                  {/* Editorial featured horizontal bookshelf */}
                  {featuredShelf.length > 0 && (
                    <section className="border-b border-line pt-4 pb-5">
                      <p className="mb-3 text-[10px] font-semibold uppercase tracking-widest text-muted">
                        Destacados
                      </p>
                      <div className="no-scrollbar -mx-1 flex gap-3.5 overflow-x-auto px-1">
                        {featuredShelf.map((b, i) => (
                          <button
                            key={`shelf-${b.sourceId}-${i}`}
                            type="button"
                            onClick={() => setSelectedBook(b)}
                            className="w-28 shrink-0 text-left transition-transform active:scale-[0.98]"
                          >
                            <BookCover
                              title={b.title}
                              author={b.author}
                              format={b.format}
                              coverPath={b.coverUrl}
                              size="grid"
                            />
                            <p className="font-editorial mt-2 line-clamp-2 text-xs font-semibold leading-snug text-fg">
                              {b.title}
                            </p>
                            <p className="mt-0.5 truncate text-[10px] text-muted">
                              {b.author || "Dominio público"}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  <div className="pt-2">
                    <p className="pt-2 text-[10px] font-semibold uppercase tracking-widest text-muted">
                      {query.trim()
                        ? `Resultados (${books.length})`
                        : "Catálogo"}
                    </p>
                    {books.map((b, idx) => (
                      <RemoteBookRow
                        key={`${b.sourceId}-${idx}`}
                        book={b}
                        downloadStage={getDownloadForBook(b)?.stage}
                        onSelect={setSelectedBook}
                        onDownload={onDownload}
                      />
                    ))}
                  </div>

                  {hasNext && (
                    <div className="py-5 text-center">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() =>
                          void executeSearch(source, query, language, page + 1, true)
                        }
                        className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-5 py-2 text-xs font-medium disabled:opacity-50"
                      >
                        {loadingMore && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>
                          {loadingMore ? "Cargando más…" : "Cargar más libros"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : opdsFeed ? (
            <div>
              <div className="flex items-center gap-2 border-b border-line py-3">
                <button
                  type="button"
                  onClick={() => {
                    if (opdsHistory.length > 1) {
                      const prevHistory = opdsHistory.slice(0, -1);
                      setOpdsHistory(prevHistory);
                      void openOpdsFeed(prevHistory[prevHistory.length - 1], false);
                    } else {
                      setOpdsFeed(null);
                      setOpdsHistory([]);
                    }
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface"
                  aria-label="Volver"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <h2 className="font-editorial truncate text-base font-semibold text-fg">
                  {opdsFeed.title}
                </h2>
              </div>
              {opdsFeed.navLinks.map((nav) => (
                <button
                  key={nav.url}
                  type="button"
                  onClick={() => void openOpdsFeed(nav.url)}
                  className="flex w-full items-center justify-between border-b border-line py-3.5 text-left text-sm font-medium text-fg"
                >
                  <span className="truncate">{nav.title}</span>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
              ))}
              {opdsFeed.books.map((b, idx) => (
                <RemoteBookRow
                  key={`${b.sourceId}-${idx}`}
                  book={b}
                  downloadStage={getDownloadForBook(b)?.stage}
                  onSelect={setSelectedBook}
                  onDownload={onDownload}
                />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] pt-2">
              <p className="py-2 text-[10px] font-semibold uppercase tracking-widest text-muted">
                Catálogos integrados
              </p>
              {BUILTIN_OPDS_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => void openOpdsFeed(preset.url)}
                  className="flex w-full items-center justify-between py-3.5 text-left"
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <p className="font-editorial truncate text-base font-semibold text-fg">
                      {preset.name}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      {preset.subtitle}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
              ))}

              {catalogs.length > 0 && (
                <>
                  <p className="pt-4 pb-2 text-[10px] font-semibold uppercase tracking-widest text-muted">
                    Tus catálogos OPDS
                  </p>
                  {catalogs.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => void openOpdsFeed(cat.url)}
                      className="flex w-full items-center justify-between py-3.5 text-left"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="font-editorial truncate text-base font-semibold text-fg">
                          {cat.name}
                        </p>
                        <p className="truncate text-[11px] text-muted">
                          {cat.url}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted" />
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </main>

      <RemoteBookDetailSheet
        book={selectedBook}
        download={selectedBook ? getDownloadForBook(selectedBook) : undefined}
        onClose={() => setSelectedBook(null)}
        onDownload={onDownload}
        onOpenBook={onOpenBook}
      />

      <OpdsManagerSheet
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        catalogs={catalogs}
        onAdd={async (name, url) => {
          await api.addOpdsCatalog(name, url);
          await loadCatalogs();
        }}
        onDelete={async (id) => {
          await api.deleteOpdsCatalog(id);
          await loadCatalogs();
        }}
        onOpenFeed={(url) => void openOpdsFeed(url)}
      />
    </div>
  );
}
