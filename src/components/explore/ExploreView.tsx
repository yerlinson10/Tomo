import {
  ArrowLeft,
  ChevronRight,
  Loader2,
  Search,
  Settings2,
  SlidersHorizontal,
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
import { AppMenuButton } from "../layout/AppMenu";
import { BottomSheet } from "../layout/BottomSheet";
import { BookCover } from "../library/BookCard";
import { DownloadBanner } from "../library/DownloadBanner";
import { OpdsManagerSheet } from "./OpdsManagerSheet";
import { RemoteBookDetailSheet } from "./RemoteBookDetailSheet";
import { RemoteBookRow } from "./RemoteBookRow";

type ExploreSource = "all" | "gutendex" | "openlibrary" | "opds";
type LanguageFilter = "all" | "es" | "en" | "fr" | "pt";

const SOURCES: Array<{ id: ExploreSource; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "gutendex", label: "Gutenberg" },
  { id: "openlibrary", label: "Open Library" },
  { id: "opds", label: "Catálogos OPDS" },
];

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

// In-memory LRU cache + in-flight request deduplication so switching filters,
// repeating queries, or scrolling to a prefetched next page is instant.
const searchCache = new Map<string, GutendexSearchResult>();
const inFlightRequests = new Map<string, Promise<GutendexSearchResult>>();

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
  while (searchCache.size > 60) {
    const oldest = searchCache.keys().next().value;
    if (oldest !== undefined) searchCache.delete(oldest);
  }
}

function makeFilterKey(src: ExploreSource, lang: LanguageFilter, q: string): string {
  return `${src}|${lang}|${q.trim().toLowerCase()}`;
}

function fetchSearchPage(
  src: Exclude<ExploreSource, "opds">,
  q: string,
  lang: LanguageFilter,
  p: number
): Promise<GutendexSearchResult> {
  const trimmed = q.trim();
  const langParam = lang === "all" ? null : lang;
  const key = `${makeFilterKey(src, lang, trimmed)}|${p}`;

  const cached = cacheGet(key);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const req = (
    src === "all"
      ? api.searchRemoteBooks(trimmed, p, langParam)
      : src === "gutendex"
      ? api.searchGutendex(trimmed, p, langParam)
      : api.searchOpenLibrary(trimmed, p, langParam)
  )
    .then((res) => {
      cacheSet(key, res);
      return res;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, req);
  return req;
}

function mergeUniqueBooks(prev: RemoteBook[], incoming: RemoteBook[]): RemoteBook[] {
  if (incoming.length === 0) return prev;
  const seen = new Set(prev.map((b) => b.sourceId));
  const merged = [...prev];
  for (const book of incoming) {
    if (!seen.has(book.sourceId)) {
      seen.add(book.sourceId);
      merged.push(book);
    }
  }
  return merged;
}

interface ExploreViewProps {
  downloads: DownloadProgressEvent[];
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
  onOpenMenu: () => void;
}

export function ExploreView({
  downloads,
  onDownload,
  onDismissDownload,
  onOpenBook,
  onOpenMenu,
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

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedBook, setSelectedBook] = useState<RemoteBook | null>(null);
  const [catalogs, setCatalogs] = useState<OpdsCatalog[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeedResult | null>(null);
  const [opdsHistory, setOpdsHistory] = useState<string[]>([]);

  const reqSeqRef = useRef(0);
  const activeFilterKeyRef = useRef(makeFilterKey("all", "es", ""));
  const loadingMoreRef = useRef(false);
  const prefetchTimerRef = useRef<number | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);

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

  const schedulePrefetch = useCallback(
    (src: Exclude<ExploreSource, "opds">, q: string, lang: LanguageFilter, nextPage: number) => {
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
      const expectedKey = makeFilterKey(src, lang, q);
      prefetchTimerRef.current = window.setTimeout(() => {
        if (activeFilterKeyRef.current !== expectedKey) return;
        void fetchSearchPage(src, q, lang, nextPage).catch(() => {});
      }, 200);
    },
    []
  );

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
      const filterKey = makeFilterKey(src, lang, trimmed);
      const cacheKey = `${filterKey}|${p}`;

      if (!append) {
        activeFilterKeyRef.current = filterKey;
      } else if (activeFilterKeyRef.current !== filterKey) {
        return;
      }

      // Always bump sequence BEFORE checking cache so stale in-flight requests
      // from previous filters can never overwrite or append to this result.
      const seq = ++reqSeqRef.current;

      const cached = cacheGet(cacheKey);
      if (cached) {
        loadingMoreRef.current = false;
        setBooks((prev) =>
          append ? mergeUniqueBooks(prev, cached.results) : cached.results
        );
        setHasNext(cached.hasNext);
        setPage(p);
        setError(null);
        setLoading(false);
        setLoadingMore(false);
        if (cached.hasNext) {
          schedulePrefetch(src, trimmed, lang, p + 1);
        }
        return;
      }

      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        loadingMoreRef.current = false;
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetchSearchPage(src, trimmed, lang, p);

        if (seq !== reqSeqRef.current || activeFilterKeyRef.current !== filterKey) {
          return;
        }
        setBooks((prev) =>
          append ? mergeUniqueBooks(prev, res.results) : res.results
        );
        setHasNext(res.hasNext);
        setPage(p);
        if (res.hasNext) {
          schedulePrefetch(src, trimmed, lang, p + 1);
        }
      } catch (e) {
        if (seq !== reqSeqRef.current || activeFilterKeyRef.current !== filterKey) {
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (seq === reqSeqRef.current) {
          loadingMoreRef.current = false;
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [schedulePrefetch]
  );

  // Fluid live debounced search whenever source, language, or query changes.
  // Immediately invalidates any in-flight pagination and resets scroll/hasNext
  // so the infinite-scroll observer can never fire with stale filter state.
  useEffect(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (source === "opds") return;

    reqSeqRef.current += 1;
    activeFilterKeyRef.current = makeFilterKey(source, language, query);
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setHasNext(false);
    setPage(1);
    mainScrollRef.current?.scrollTo({ top: 0 });

    const delay = query.trim().length > 0 ? 320 : 0;
    const timer = window.setTimeout(() => {
      void executeSearch(source, query, language, 1, false);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = null;
      }
    };
  }, [source, language, query, executeSearch]);

  // Infinite scroll: load next page ~600px before reaching the bottom (usually a 0ms cache hit)
  useEffect(() => {
    if (source === "opds" || !hasNext || loading || loadingMore) return;
    const sentinel = loadMoreRef.current;
    const root = mainScrollRef.current;
    if (!sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMoreRef.current) {
          void executeSearch(source, query, language, page + 1, true);
        }
      },
      { root, rootMargin: "0px 0px 600px 0px", threshold: 0.01 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [source, query, language, page, hasNext, loading, loadingMore, executeSearch]);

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
    downloads.find(
      (d) =>
        (d.sourceKey && d.sourceKey === book.sourceId) ||
        (!d.sourceKey && d.title === book.title)
    );

  const activeFilterCount =
    (source !== "all" ? 1 : 0) + (language !== "all" ? 1 : 0);

  const activeSummary = [
    SOURCES.find((s) => s.id === source)?.label,
    source !== "opds"
      ? LANGUAGES.find((l) => l.id === language)?.label
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const featuredShelf =
    source !== "opds" && !query.trim() && books.length >= 4
      ? books.slice(0, 6)
      : [];

  return (
    <div className="animate-view-enter flex h-full flex-col bg-app text-fg">
      <header className="safe-top relative border-b border-line bg-app/95 px-4 pb-3 pt-4 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-fg">
                Explorar
              </h1>
              <p className="text-[11px] text-muted">{activeSummary}</p>
            </div>
          </div>
          {source === "opds" && (
            <button
              type="button"
              onClick={() => setManagerOpen(true)}
              className="btn-soft flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Gestionar</span>
            </button>
          )}
        </div>

        {/* Compact Search Bar + Filter Icon side-by-side */}
        <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (source === "opds") setSource("all");
              else void executeSearch(source, query, language, 1, false);
            }}
            className="flex flex-1 items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 transition-colors focus-within:border-[var(--brand)]"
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
              onChange={(e) => {
                if (source === "opds") setSource("all");
                setQuery(e.target.value);
              }}
              placeholder="Buscar título, autor o género…"
              className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="btn-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition-all active:scale-95 ${
              activeFilterCount > 0
                ? "border-[var(--accent-soft-border)] bg-brand-soft text-brand"
                : "border-line bg-surface text-fg"
            }`}
            aria-label="Filtros de fuente e idioma"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {activeFilterCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand text-[9px] font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Indeterminate progress bar when searching */}
        {loading && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 overflow-hidden bg-surface">
            <div className="animate-loading-bar h-full w-2/5 bg-brand" />
          </div>
        )}
      </header>

      <main ref={mainScrollRef} className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={onOpenBook}
          />

          {error && (
            <div className="my-3 rounded-2xl border border-[var(--danger)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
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
                  <p className="text-sm font-semibold text-fg">Sin resultados</p>
                  <p className="mt-1 text-xs text-muted">
                    No encontramos libros para “{query}” en{" "}
                    {LANGUAGES.find((l) => l.id === language)?.label}. Prueba
                    cambiar los filtros.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
                    className="btn-soft mt-4 rounded-full px-4 py-2 text-xs font-medium"
                  >
                    Abrir filtros
                  </button>
                </div>
              ) : (
                <div
                  className={`transition-opacity ${
                    loading ? "opacity-55" : "opacity-100"
                  }`}
                >
                  {/* Featured horizontal bookshelf */}
                  {featuredShelf.length > 0 && (
                    <section className="border-b border-line pt-4 pb-5">
                      <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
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
                            <p className="mt-2 line-clamp-2 text-xs font-semibold leading-snug text-fg">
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
                    <p className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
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

                  {/* Infinite scroll sentinel */}
                  {hasNext && (
                    <div
                      ref={loadMoreRef}
                      className="flex items-center justify-center gap-2 py-6 text-xs text-muted"
                    >
                      {loadingMore && (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin text-brand" />
                          <span>Cargando más libros…</span>
                        </>
                      )}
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
                  className="btn-soft flex h-8 w-8 items-center justify-center rounded-full"
                  aria-label="Volver"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <h2 className="truncate text-sm font-semibold text-fg">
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
              <p className="py-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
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
                    <p className="truncate text-sm font-semibold text-fg">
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
                  <p className="pt-4 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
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
                        <p className="truncate text-sm font-semibold text-fg">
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

      {/* Consolidated Filters Bottom Sheet */}
      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros de exploración"
      >
        <div className="space-y-5 pb-3">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted">Fuente</p>
            <div className="grid grid-cols-2 gap-2">
              {SOURCES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSource(s.id)}
                  className={`rounded-xl border py-2.5 text-xs font-medium transition-all active:scale-95 ${
                    source === s.id
                      ? "border-transparent bg-brand"
                      : "border-line bg-surface text-fg"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {source !== "opds" && (
            <>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted">Idioma</p>
                <div className="flex flex-wrap gap-2">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setLanguage(lang.id)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all active:scale-95 ${
                        language === lang.id
                          ? "border-transparent bg-brand"
                          : "border-line bg-surface text-fg"
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted">Temas rápidos</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_TOPICS.map((topic) => (
                    <button
                      key={topic.label}
                      type="button"
                      onClick={() => {
                        setQuery(topic.query);
                        setFiltersOpen(false);
                      }}
                      className={`rounded-full border px-3 py-1.5 text-xs transition-all active:scale-95 ${
                        query.trim().toLowerCase() === topic.query
                          ? "border-[var(--brand)] bg-brand-soft text-brand font-medium"
                          : "border-line bg-surface text-muted hover:text-fg"
                      }`}
                    >
                      {topic.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                setFiltersOpen(false);
                setManagerOpen(true);
              }}
              className="btn-soft flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-medium"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Catálogos OPDS</span>
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="btn-primary rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              Aplicar
            </button>
          </div>
        </div>
      </BottomSheet>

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
