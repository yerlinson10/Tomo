import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Compass,
  Feather,
  Globe,
  Loader2,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useScrollDirection } from "../../hooks/useScrollDirection";
import { haptic } from "../../lib/haptics";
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
import { PullToRefresh } from "../ui/PullToRefresh";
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

const FEATURED_BANNERS = [
  {
    id: "classics",
    tag: "Selección editorial",
    title: "Clásicos que nunca pasan de moda",
    subtitle: "Ediciones gratuitas en EPUB",
    query: "classics",
    className: "bg-brand text-brand-fg",
  },
  {
    id: "philosophy",
    tag: "Para pensar",
    title: "Filosofía y grandes ensayos",
    subtitle: "De los estoicos a la modernidad",
    query: "philosophy",
    className: "bg-surface-raised text-ink border border-border",
  },
  {
    id: "scifi",
    tag: "Imaginación",
    title: "Ciencia ficción y aventura",
    subtitle: "Verne, Wells y más pioneros",
    query: "science fiction",
    className: "bg-surface-raised text-ink border border-border",
  },
];

const GENRE_LIST = [
  { label: "Clásicos", query: "classics", icon: BookOpen },
  { label: "Ficción", query: "fiction", icon: Feather },
  { label: "Filosofía", query: "philosophy", icon: Sparkles },
  { label: "Misterio", query: "mystery", icon: Search },
  { label: "Historia", query: "history", icon: Globe },
  { label: "Ciencia Ficción", query: "science fiction", icon: Sparkles },
  { label: "Aventura", query: "adventure", icon: Compass },
];

const BUILTIN_OPDS_PRESETS = [
  {
    name: "Standard Ebooks",
    subtitle: "Ediciones cuidadas de dominio público (EPUB)",
    url: "https://standardebooks.org/feeds/opds",
  },
];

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
  externalSearch?: { query: string; nonce: number } | null;
  reselectNonce?: number;
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
  onOpenMenu: () => void;
}

export function ExploreView({
  downloads,
  externalSearch,
  reselectNonce = 0,
  onDownload,
  onDismissDownload,
  onOpenBook,
  onOpenMenu,
}: ExploreViewProps) {
  const [source, setSource] = useState<ExploreSource>("all");
  const [language, setLanguage] = useState<LanguageFilter>("es");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [showAllList, setShowAllList] = useState(false);
  const [books, setBooks] = useState<RemoteBook[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedBook, setSelectedBook] = useState<RemoteBook | null>(null);
  const [catalogs, setCatalogs] = useState<OpdsCatalog[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeedResult | null>(null);
  const [opdsHistory, setOpdsHistory] = useState<string[]>([]);

  const reqSeqRef = useRef(0);
  const activeFilterKeyRef = useRef(makeFilterKey("all", "es", ""));
  const loadingMoreRef = useRef(false);
  const prefetchTimerRef = useRef<number | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const { scrolled } = useScrollDirection(mainScrollRef);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (reselectNonce > 0) {
      if (showAllList || query.trim()) {
        setQuery("");
        setShowAllList(false);
        setSearchOpen(false);
      }
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [reselectNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchOpen]);

  // Recibir búsqueda o categoría desde Inicio
  useEffect(() => {
    if (!externalSearch) return;
    if (source === "opds") setSource("all");
    setQuery(externalSearch.query);
    setShowAllList(externalSearch.query.trim().length > 0);
    if (externalSearch.query.trim().length > 0) setSearchOpen(true);
  }, [externalSearch]);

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
    (
      src: Exclude<ExploreSource, "opds">,
      q: string,
      lang: LanguageFilter,
      nextPage: number
    ) => {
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

    const delay = query.trim().length > 0 ? 300 : 0;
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
  }, [
    source,
    query,
    language,
    page,
    hasNext,
    loading,
    loadingMore,
    showAllList,
    books.length,
    executeSearch,
  ]);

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

  const isStorefrontMode = source !== "opds" && !query.trim() && !showAllList;
  const topThree = books.slice(0, 3);
  const alwaysBest = books.slice(0, 8);
  const topRated = books.slice(3, 11);
  const catalogStream = books.slice(11);

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header
        className={`safe-top relative border-b bg-canvas px-4 pb-2 pt-3 transition-colors duration-200 ${
          scrolled ? "border-border" : "border-transparent"
        }`}
      >
        <div className="mx-auto flex h-10 max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {showAllList || query.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setShowAllList(false);
                  setSearchOpen(false);
                }}
                className="btn-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink"
                aria-label="Volver a Explorar"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <AppMenuButton onOpen={onOpenMenu} />
            )}
            <h1 className="truncate text-[24px] font-bold leading-none tracking-tight text-ink">
              {query.trim()
                ? query.trim()
                : showAllList
                ? "Todos los libros"
                : "Explorar"}
            </h1>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (searchOpen && query) {
                  setQuery("");
                  setShowAllList(false);
                }
                setSearchOpen((v) => !v);
              }}
              className={`btn-icon flex h-10 w-10 items-center justify-center rounded-full ${
                searchOpen || query ? "bg-surface text-brand" : "text-ink-muted"
              }`}
              aria-label="Buscar en catálogo"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            {source === "opds" && (
              <button
                type="button"
                onClick={() => setManagerOpen(true)}
                className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-brand"
                aria-label="Gestionar catálogos OPDS"
              >
                <Settings2 className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="btn-icon relative flex h-10 w-10 items-center justify-center rounded-full text-ink-muted"
              aria-label="Filtros"
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" />
              {(source !== "all" || language !== "es" || query.trim() !== "") && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand"
                />
              )}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {(searchOpen || query) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="mx-auto max-w-2xl overflow-hidden"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (source === "opds") setSource("all");
                  else void executeSearch(source, query, language, 1, false);
                }}
                className="mt-3 pb-1"
              >
                <div className="flex items-center gap-2 rounded-full border border-border bg-surface-raised px-3.5 py-2.5 transition-colors focus-within:border-brand">
                  {loading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" />
                  ) : (
                    <Search className="h-4 w-4 shrink-0 text-ink-subtle" />
                  )}
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    value={query}
                    onChange={(e) => {
                      if (source === "opds") setSource("all");
                      setQuery(e.target.value);
                    }}
                    placeholder="Buscar título, autor o género…"
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setShowAllList(false);
                      }}
                      className="btn-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:text-ink"
                      aria-label="Limpiar búsqueda"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>

        {loading && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 overflow-hidden bg-surface">
            <div className="animate-loading-bar h-full w-2/5 bg-brand" />
          </div>
        )}
      </header>

      <main
        ref={mainScrollRef}
        className="animate-view-enter flex-1 overflow-y-auto px-4 pb-24"
      >
        <PullToRefresh
          scrollRef={mainScrollRef}
          onRefresh={async () => {
            if (source === "opds") return;
            searchCache.delete(`${makeFilterKey(source, language, query)}|1`);
            await executeSearch(source, query, language, 1, false);
            haptic("selection");
          }}
        >
        <div className="mx-auto max-w-2xl">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={onOpenBook}
          />

          {error && (
            <div className="my-3 rounded-[var(--radius-control)] border border-rust bg-surface-raised px-3.5 py-2.5 text-xs text-rust">
              {error}
            </div>
          )}

          {loading && books.length === 0 && !opdsFeed ? (
            <div className="space-y-4 py-4">
              <div className="h-28 w-full animate-pulse rounded-[var(--radius-card)] bg-surface-raised" />
              <div className="grid grid-cols-4 gap-2.5">
                {Array.from({ length: 4 }, (_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] animate-pulse rounded-[var(--radius-chip)] bg-surface-raised"
                  />
                ))}
              </div>
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex animate-pulse items-center gap-3 py-2">
                  <div className="h-16 w-11 rounded bg-surface-raised" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/4 rounded bg-surface-raised" />
                    <div className="h-3 w-1/2 rounded bg-surface-raised" />
                  </div>
                </div>
              ))}
            </div>
          ) : source !== "opds" ? (
            books.length === 0 ? (
              <div className="py-14 text-center">
                <p className="text-sm font-semibold text-ink">Sin resultados</p>
                <p className="mt-1 text-xs text-ink-muted">
                  No encontramos libros para “{query}” en{" "}
                  {LANGUAGES.find((l) => l.id === language)?.label}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSource("all");
                    setLanguage("all");
                  }}
                  className="btn-soft mt-4 rounded-full px-4 py-2 text-xs font-medium"
                >
                  Quitar filtros
                </button>
              </div>
            ) : isStorefrontMode ? (
              /* Vista escaparate estilo Book Store adaptada */
              <div className="space-y-7 pt-3 pb-4">
                {/* 1. Novedades y destacados */}
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold tracking-tight text-ink">
                    Novedades y destacados
                  </h2>
                  <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                    {FEATURED_BANNERS.map((banner) => (
                      <motion.button
                        key={banner.id}
                        type="button"
                        whileTap={{ scale: 0.975 }}
                        transition={{ duration: 0.09 }}
                        onClick={() => {
                          setQuery(banner.query);
                          setShowAllList(true);
                        }}
                        className={`flex h-[112px] w-[264px] shrink-0 flex-col justify-between rounded-[var(--radius-card)] p-4 text-left ${banner.className}`}
                      >
                        <span className="text-[10px] font-semibold uppercase tracking-wider opacity-75">
                          {banner.tag}
                        </span>
                        <div>
                          <p className="text-[15px] font-bold leading-snug">
                            {banner.title}
                          </p>
                          <p className="mt-0.5 text-xs opacity-80">{banner.subtitle}</p>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </section>

                {/* 2. Siempre imprescindibles (mosaico compacto 2 filas) */}
                {alwaysBest.length >= 4 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[17px] font-bold tracking-tight text-ink">
                        Siempre imprescindibles
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowAllList(true)}
                        className="text-xs font-semibold text-brand active:opacity-70"
                      >
                        Ver todo
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-2.5">
                      {alwaysBest.map((book, idx) => (
                        <motion.button
                          key={`best-${book.sourceId}-${idx}`}
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={{ duration: 0.09 }}
                          onClick={() => setSelectedBook(book)}
                          className="text-left"
                        >
                          <BookCover
                            title={book.title}
                            author={book.author}
                            format={book.format}
                            coverPath={book.coverUrl}
                            size="grid"
                          />
                        </motion.button>
                      ))}
                    </div>
                  </section>
                )}

                {/* 3. Top libros (ranking numerado 1, 2, 3) */}
                {topThree.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[17px] font-bold tracking-tight text-ink">
                        Top libros
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowAllList(true)}
                        className="text-xs font-semibold text-brand active:opacity-70"
                      >
                        Ver todo
                      </button>
                    </div>
                    <div className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface-raised px-3.5">
                      {topThree.map((book, idx) => {
                        const dl = getDownloadForBook(book);
                        return (
                          <div
                            key={`top-${book.sourceId}-${idx}`}
                            className="flex items-center gap-3 py-3"
                          >
                            <span className="tabular-nums w-4 text-center text-base font-bold text-ink-subtle">
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedBook(book)}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                              <BookCover
                                title={book.title}
                                author={book.author}
                                format={book.format}
                                coverPath={book.coverUrl}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="line-clamp-1 text-sm font-semibold text-ink">
                                  {book.title}
                                </p>
                                <p className="truncate text-xs text-ink-muted">
                                  {book.author || "Dominio público"}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              disabled={dl?.stage === "downloading" || dl?.stage === "processing"}
                              onClick={() =>
                                dl?.stage === "ready" && dl.bookId
                                  ? onOpenBook(dl.bookId)
                                  : onDownload(book)
                              }
                              className="shrink-0 rounded-full bg-brand-soft px-3 py-1.5 text-xs font-semibold text-brand transition-transform active:scale-95 disabled:opacity-60"
                            >
                              {dl?.stage === "ready"
                                ? "Abrir"
                                : dl?.stage === "downloading" || dl?.stage === "processing"
                                ? "…"
                                : "Obtener"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* 4. Destacados (carrusel amplio) */}
                {topRated.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[17px] font-bold tracking-tight text-ink">
                        Más populares
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowAllList(true)}
                        className="text-xs font-semibold text-brand active:opacity-70"
                      >
                        Ver todo
                      </button>
                    </div>
                    <div className="no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1">
                      {topRated.map((book, idx) => (
                        <motion.button
                          key={`rated-${book.sourceId}-${idx}`}
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={{ duration: 0.09 }}
                          onClick={() => setSelectedBook(book)}
                          className="w-[126px] shrink-0 text-left"
                        >
                          <BookCover
                            title={book.title}
                            author={book.author}
                            format={book.format}
                            coverPath={book.coverUrl}
                            size="grid"
                          />
                          <p className="mt-2 line-clamp-2 text-xs font-semibold leading-snug text-ink">
                            {book.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                            {book.author || "Dominio público"}
                          </p>
                        </motion.button>
                      ))}
                    </div>
                  </section>
                )}

                {/* 5. Lista limpia de Géneros */}
                <section className="space-y-2">
                  <h2 className="text-[17px] font-bold tracking-tight text-ink">
                    Géneros
                  </h2>
                  <div className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface-raised px-3.5">
                    {GENRE_LIST.map(({ label, query: gQuery, icon: Icon }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setQuery(gQuery);
                          setShowAllList(true);
                        }}
                        className="flex w-full items-center justify-between py-3 text-left transition-opacity active:opacity-70"
                      >
                        <span className="flex items-center gap-3 text-sm font-medium text-ink">
                          <Icon className="h-4 w-4 text-ink-subtle" />
                          {label}
                        </span>
                        <ChevronRight className="h-4 w-4 text-ink-subtle" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowAllList(true)}
                      className="flex w-full items-center justify-between py-3 text-left text-sm font-semibold text-brand transition-opacity active:opacity-70"
                    >
                      <span>Ver catálogo completo</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>

                {/* 6. Catálogo continuo con scroll infinito */}
                {catalogStream.length > 0 && (
                  <section className="space-y-1">
                    <div className="pb-1">
                      <h2 className="text-[17px] font-bold tracking-tight text-ink">
                        Más en el catálogo
                      </h2>
                      <p className="text-xs text-ink-muted">
                        Desliza para seguir descubriendo libros gratuitos
                      </p>
                    </div>
                    {catalogStream.map((b, idx) => (
                      <RemoteBookRow
                        key={`store-stream-${b.sourceId}-${idx}`}
                        book={b}
                        downloadStage={getDownloadForBook(b)?.stage}
                        onSelect={setSelectedBook}
                        onDownload={onDownload}
                      />
                    ))}
                  </section>
                )}

                {hasNext && (
                  <div ref={loadMoreRef} className="py-2">
                    {loadingMore && (
                      <div className="divide-y divide-border">
                        {Array.from({ length: 3 }, (_, i) => (
                          <div key={i} className="flex items-center gap-3.5 py-3.5">
                            <div className="skeleton-shimmer h-20 w-14 shrink-0 rounded-[var(--radius-chip)]" />
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="skeleton-shimmer h-3.5 w-3/4 rounded-full" />
                              <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
                            </div>
                            <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-full" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Vista Lista completa / Resultados de búsqueda */
              <div
                className={`pt-2 transition-opacity ${
                  loading ? "opacity-55" : "opacity-100"
                }`}
              >
                <p className="pb-1 pt-2 text-xs font-medium text-ink-muted">
                  {query.trim()
                    ? `Resultados (${books.length})`
                    : `Catálogo (${books.length})`}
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

                {hasNext && (
                  <div ref={loadMoreRef} className="py-2">
                    {loadingMore && (
                      <div className="divide-y divide-border">
                        {Array.from({ length: 3 }, (_, i) => (
                          <div key={i} className="flex items-center gap-3.5 py-3.5">
                            <div className="skeleton-shimmer h-20 w-14 shrink-0 rounded-[var(--radius-chip)]" />
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="skeleton-shimmer h-3.5 w-3/4 rounded-full" />
                              <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
                            </div>
                            <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-full" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          ) : opdsFeed ? (
            <div>
              <div className="flex items-center gap-2 border-b border-border py-3">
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
                <h2 className="truncate text-sm font-semibold text-ink">
                  {opdsFeed.title}
                </h2>
              </div>
              {opdsFeed.navLinks.map((nav) => (
                <button
                  key={nav.url}
                  type="button"
                  onClick={() => void openOpdsFeed(nav.url)}
                  className="flex w-full items-center justify-between border-b border-border py-3.5 text-left text-sm font-medium text-ink"
                >
                  <span className="truncate">{nav.title}</span>
                  <ChevronRight className="h-4 w-4 text-ink-subtle" />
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
            <div className="divide-y divide-border pt-2">
              <p className="py-2 text-xs font-medium text-ink-muted">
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
                    <p className="truncate text-sm font-semibold text-ink">
                      {preset.name}
                    </p>
                    <p className="truncate text-[11px] text-ink-muted">
                      {preset.subtitle}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-ink-subtle" />
                </button>
              ))}

              {catalogs.length > 0 && (
                <>
                  <p className="pb-2 pt-4 text-xs font-medium text-ink-muted">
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
                        <p className="truncate text-sm font-semibold text-ink">
                          {cat.name}
                        </p>
                        <p className="truncate text-[11px] text-ink-muted">
                          {cat.url}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-ink-subtle" />
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
        </PullToRefresh>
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

      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros"
      >
        <div className="space-y-5 pb-2">
          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-muted">Fuente</p>
            <div className="flex flex-wrap gap-2">
              {SOURCES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSource(item.id)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
                    source === item.id
                      ? "border-transparent bg-brand text-brand-fg"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {source !== "opds" && (
            <>
              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-muted">Idioma</p>
                <div className="flex flex-wrap gap-2">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setLanguage(lang.id)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
                        language === lang.id
                          ? "border-transparent bg-brand text-brand-fg"
                          : "border-border bg-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-muted">Géneros</p>
                <div className="flex flex-wrap gap-2">
                  {GENRE_LIST.map((genre) => {
                    const active =
                      query.trim().toLowerCase() === genre.query.toLowerCase();
                    return (
                      <button
                        key={genre.label}
                        type="button"
                        onClick={() => {
                          if (active) {
                            setQuery("");
                            setShowAllList(false);
                          } else {
                            setQuery(genre.query);
                            setShowAllList(true);
                            setFiltersOpen(false);
                          }
                        }}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
                          active
                            ? "border-transparent bg-brand text-brand-fg"
                            : "border-border bg-surface text-ink-muted hover:text-ink"
                        }`}
                      >
                        {genre.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <div className="flex items-center gap-2 pt-2">
            {(source !== "all" || language !== "es" || query.trim() !== "") && (
              <button
                type="button"
                onClick={() => {
                  setSource("all");
                  setLanguage("es");
                  setQuery("");
                  setShowAllList(false);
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
    </div>
  );
}
