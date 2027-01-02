import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  BookOpen,
  Feather,
  Moon,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RemoteBookDetailSheet } from "../components/explore/RemoteBookDetailSheet";
import { RemoteBookRow } from "../components/explore/RemoteBookRow";
import { AppMenuButton } from "../components/layout/AppMenu";
import { BookCover } from "../components/library/BookCard";
import { DownloadBanner } from "../components/library/DownloadBanner";
import { PullToRefresh } from "../components/ui/PullToRefresh";
import type { useReadingStats } from "../hooks/useReadingStats";
import { useScrollDirection } from "../hooks/useScrollDirection";
import { haptic } from "../lib/haptics";
import { api } from "../lib/ipc";
import { buildReaderProfile, scoreCandidateBook } from "../lib/readerProfile";
import type { BookSummary } from "../types/book";
import type { DownloadProgressEvent, RemoteBook } from "../types/catalog";
import type { ReaderTheme } from "../types/settings";

type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface ScoredRecommendation {
  book: RemoteBook;
  reason: string;
  score: number;
}

interface HomePageProps {
  books: BookSummary[];
  downloads: DownloadProgressEvent[];
  theme: ReaderTheme;
  statsSummary: StatsSummary;
  reselectNonce?: number;
  onCycleTheme: () => void;
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
  onGoExplore: (initialQuery?: string) => void;
  onGoLibrary: () => void;
  onOpenMenu: () => void;
}

const HOME_CATEGORIES = [
  {
    id: "classics",
    label: "Clásicos",
    subtitle: "Obras universales",
    query: "classics",
    accentBg: "bg-[#E7F3EE] dark:bg-[#173026]",
    accentDot: "bg-[#1B6B50] dark:bg-[#2EB886]",
  },
  {
    id: "fiction",
    label: "Ficción",
    subtitle: "Novela y relatos",
    query: "fiction",
    accentBg: "bg-[#EEF2F6] dark:bg-[#1A242D]",
    accentDot: "bg-[#2C5A82] dark:bg-[#5B95C5]",
  },
  {
    id: "philosophy",
    label: "Filosofía",
    subtitle: "Ideas y ensayos",
    query: "philosophy",
    accentBg: "bg-[#F6F1E6] dark:bg-[#2B2418]",
    accentDot: "bg-[#9E6B1E] dark:bg-[#DBA447]",
  },
  {
    id: "mystery",
    label: "Misterio",
    subtitle: "Intriga y suspenso",
    query: "mystery",
    accentBg: "bg-[#F3EDF2] dark:bg-[#281E27]",
    accentDot: "bg-[#7A3F6E] dark:bg-[#C07CB2]",
  },
  {
    id: "history",
    label: "Historia",
    subtitle: "Crónicas y época",
    query: "history",
    accentBg: "bg-[#F4EEEA] dark:bg-[#2B201C]",
    accentDot: "bg-[#8F4A32] dark:bg-[#CF7D60]",
  },
  {
    id: "scifi",
    label: "Ciencia Ficción",
    subtitle: "Mundos futuros",
    query: "science fiction",
    accentBg: "bg-[#EAF3F2] dark:bg-[#172A29]",
    accentDot: "bg-[#1F6B66] dark:bg-[#49B2AA]",
  },
];

const PERSISTENT_CACHE_KEY = "tomo.home.recs.v1";
const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 horas

// Caché en memoria por consulta
const profileQueryCache = new Map<string, RemoteBook[]>();

function loadPersistedRecs(signature: string): ScoredRecommendation[] | null {
  try {
    const raw = localStorage.getItem(PERSISTENT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      signature: string;
      savedAt: number;
      items: ScoredRecommendation[];
    };
    if (
      parsed.signature === signature &&
      Date.now() - parsed.savedAt < CACHE_TTL_MS &&
      Array.isArray(parsed.items) &&
      parsed.items.length > 0
    ) {
      return parsed.items;
    }
    return null;
  } catch {
    return null;
  }
}

function savePersistedRecs(signature: string, items: ScoredRecommendation[]) {
  if (items.length === 0) return;
  try {
    localStorage.setItem(
      PERSISTENT_CACHE_KEY,
      JSON.stringify({
        signature,
        savedAt: Date.now(),
        items: items.slice(0, 30),
      })
    );
  } catch {
    // Ignore quota errors
  }
}

function matchesAllowedLanguage(book: RemoteBook, preferredLang: string): boolean {
  const lang = (book.language ?? "").toLowerCase().trim();
  if (!lang || lang === "und") {
    return !/[\u0400-\u04FF\u0600-\u06FF\u4E00-\u9FFF\u3040-\u30FF]/.test(book.title);
  }
  if (lang.startsWith(preferredLang)) return true;
  if (preferredLang === "es" && (lang === "en" || lang.startsWith("en-") || lang === "eng")) {
    return true;
  }
  if (lang === "spa" && preferredLang === "es") return true;
  return false;
}

async function fetchProfileSliceFast(
  query: string,
  page: number,
  lang: string | null
): Promise<RemoteBook[]> {
  const key = `${lang ?? "all"}|${query.toLowerCase()}|${page}`;
  const hit = profileQueryCache.get(key);
  if (hit) return hit;

  const preferred = lang ?? "es";
  const res = await api.searchRemoteBooks(query, page, lang);
  const filtered = res.results.filter((b) => matchesAllowedLanguage(b, preferred));
  profileQueryCache.set(key, filtered);
  return filtered;
}

function CarouselSkeleton({ count = 4, cardWidth = "w-[114px]" }: { count?: number; cardWidth?: string }) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${cardWidth} shrink-0 space-y-2`}>
          <div className="skeleton-shimmer aspect-[2/3] w-full rounded-[var(--radius-chip)]" />
          <div className="skeleton-shimmer h-3 w-4/5 rounded-full" />
          <div className="skeleton-shimmer h-2.5 w-3/5 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function RowSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3.5 py-3.5">
          <div className="skeleton-shimmer h-20 w-14 shrink-0 rounded-[var(--radius-chip)]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="skeleton-shimmer h-3.5 w-3/4 rounded-full" />
            <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
            <div className="flex gap-1.5 pt-1">
              <div className="skeleton-shimmer h-4 w-16 rounded-full" />
              <div className="skeleton-shimmer h-4 w-12 rounded-full" />
            </div>
          </div>
          <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function HomePage({
  books,
  downloads,
  theme,
  reselectNonce = 0,
  onCycleTheme,
  onDownload,
  onDismissDownload,
  onOpenBook,
  onGoExplore,
  onOpenMenu,
}: HomePageProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [feedMode, setFeedMode] = useState<"home" | "for-you">("home");
  const [recommendations, setRecommendations] = useState<ScoredRecommendation[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [selectedBook, setSelectedBook] = useState<RemoteBook | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const { scrolled } = useScrollDirection(mainScrollRef);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const cursorRef = useRef({ planIndex: 0, page: 1 });
  const seenIdsRef = useRef<Set<string>>(new Set());
  const loadingMoreRef = useRef(false);
  const runIdRef = useRef(0);

  const profile = useMemo(() => buildReaderProfile(books), [books]);

  const ownedTitles = useMemo(
    () => new Set(books.map((b) => b.title.trim().toLowerCase())),
    [books]
  );

  const activeBook = useMemo(() => {
    const sorted = [...books].sort(
      (a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)
    );
    return sorted.find((b) => !b.isRead) ?? sorted[0] ?? null;
  }, [books]);

  // Carga progresiva: pinta en cuanto llega la PRIMERA semilla sin esperar a las demás
  const loadInitialFeed = useCallback(
    async (forceRefresh = false) => {
      const runId = ++runIdRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setHasMore(true);

      // 1. Hidratación instantánea (0ms) desde caché persistente si coincide el perfil
      if (!forceRefresh) {
        const cached = loadPersistedRecs(profile.signature);
        if (cached && cached.length > 0) {
          const filtered = cached.filter(
            (c) => !ownedTitles.has(c.book.title.trim().toLowerCase())
          );
          seenIdsRef.current = new Set(filtered.map((c) => c.book.sourceId));
          cursorRef.current = {
            planIndex: Math.min(3, profile.queryPlan.length),
            page: 1,
          };
          setRecommendations(filtered);
          setLoadingInitial(false);
          return;
        }
      } else {
        profileQueryCache.clear();
      }

    setLoadingInitial(true);
    seenIdsRef.current = new Set();
    const initialSeeds = profile.queryPlan.slice(0, 3);
    cursorRef.current = {
      planIndex: Math.min(3, profile.queryPlan.length),
      page: 1,
    };

    const collected: ScoredRecommendation[] = [];

    const tasks = initialSeeds.map(async (seed) => {
      try {
        const items = await fetchProfileSliceFast(
          seed.query,
          1,
          profile.preferredLanguage
        );
        if (runId !== runIdRef.current) return;

        let changed = false;
        for (const book of items) {
          const titleKey = book.title.trim().toLowerCase();
          if (
            ownedTitles.has(titleKey) ||
            seenIdsRef.current.has(book.sourceId)
          ) {
            continue;
          }
          seenIdsRef.current.add(book.sourceId);
          collected.push({
            book,
            reason: seed.reason,
            score: scoreCandidateBook(book, profile, seed.weight),
          });
          changed = true;
        }

        if (changed) {
          const sorted = [...collected].sort((a, b) => b.score - a.score);
          setRecommendations(sorted);
          setLoadingInitial(false);
        }
      } catch {
        // Ignorar fallo individual para no bloquear las demás semillas
      }
    });

    await Promise.allSettled(tasks);

    if (runId !== runIdRef.current) return;

    // Si las 3 semillas en el idioma preferido devolvieron muy poco, hacemos 1 respaldo rápido
    if (collected.length < 4) {
      try {
        const fallback = await fetchProfileSliceFast("", 1, profile.preferredLanguage);
        if (runId === runIdRef.current) {
          for (const book of fallback) {
            const titleKey = book.title.trim().toLowerCase();
            if (!ownedTitles.has(titleKey) && !seenIdsRef.current.has(book.sourceId)) {
              seenIdsRef.current.add(book.sourceId);
              collected.push({
                book,
                reason: "Populares del catálogo",
                score: scoreCandidateBook(book, profile, 0.7),
              });
            }
          }
          const sorted = [...collected].sort((a, b) => b.score - a.score);
          setRecommendations(sorted);
        }
      } catch {
        // Ignore fallback failure
      }
    }

    if (runId === runIdRef.current) {
      const finalSorted = [...collected].sort((a, b) => b.score - a.score);
      savePersistedRecs(profile.signature, finalSorted);
      setLoadingInitial(false);
    }
    },
    [profile, ownedTitles]
  );

  // Scroll infinito rápido: pide 2 semillas en paralelo y añade al instante
  const loadNextBatch = useCallback(async () => {
    if (
      loadingMoreRef.current ||
      loadingInitial ||
      !hasMore ||
      profile.queryPlan.length === 0
    ) {
      return;
    }
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const runId = runIdRef.current;

    try {
      const seedsToFetch: Array<{
        seed: (typeof profile.queryPlan)[number];
        page: number;
      }> = [];
      for (let i = 0; i < 2; i++) {
        const { planIndex, page } = cursorRef.current;
        if (page > 6) {
          setHasMore(false);
          break;
        }
        const seed = profile.queryPlan[planIndex % profile.queryPlan.length];
        const nextPlanIndex = (planIndex + 1) % profile.queryPlan.length;
        const nextPage = nextPlanIndex === 0 ? page + 1 : page;
        cursorRef.current = { planIndex: nextPlanIndex, page: nextPage };
        seedsToFetch.push({ seed, page });
      }

      if (seedsToFetch.length === 0) {
        setHasMore(false);
        return;
      }

      const batches = await Promise.all(
        seedsToFetch.map(async ({ seed, page }) => {
          try {
            const items = await fetchProfileSliceFast(
              seed.query,
              page,
              profile.preferredLanguage
            );
            return items.map((book) => ({
              book,
              reason: seed.reason,
              score: scoreCandidateBook(book, profile, seed.weight),
            }));
          } catch {
            return [];
          }
        })
      );

      if (runId !== runIdRef.current) return;

      const added: ScoredRecommendation[] = [];
      for (const batch of batches) {
        for (const item of batch) {
          const titleKey = item.book.title.trim().toLowerCase();
          if (
            ownedTitles.has(titleKey) ||
            seenIdsRef.current.has(item.book.sourceId)
          ) {
            continue;
          }
          seenIdsRef.current.add(item.book.sourceId);
          added.push(item);
        }
      }

      if (added.length > 0) {
        added.sort((a, b) => b.score - a.score);
        setRecommendations((prev) => [...prev, ...added]);
      } else if (cursorRef.current.page > 6) {
        setHasMore(false);
      }
    } finally {
      loadingMoreRef.current = false;
      if (runId === runIdRef.current) {
        setLoadingMore(false);
      }
    }
  }, [hasMore, loadingInitial, ownedTitles, profile]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (reselectNonce > 0) {
      if (feedMode !== "home") setFeedMode("home");
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [reselectNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadInitialFeed(false);
  }, [profile.signature]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = mainScrollRef.current;
    if (!sentinel || !root || !hasMore || loadingInitial || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMoreRef.current) {
          void loadNextBatch();
        }
      },
      { root, rootMargin: "0px 0px 420px 0px", threshold: 0.01 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingInitial, loadingMore, loadNextBatch, feedMode, recommendations.length]);

  const getDownloadForBook = (book: RemoteBook) =>
    downloads.find(
      (d) =>
        (d.sourceKey && d.sourceKey === book.sourceId) ||
        (!d.sourceKey && d.title === book.title)
    );

  const topCarousel = recommendations.slice(0, 10);
  const secondCarousel = recommendations.slice(10, 18);
  const streamItems = recommendations.slice(18);

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header
        className={`safe-top border-b bg-canvas px-4 pb-2 pt-3 transition-colors duration-200 ${
          scrolled ? "border-border" : "border-transparent"
        }`}
      >
        <div className="mx-auto flex h-10 max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {feedMode === "for-you" ? (
              <button
                type="button"
                onClick={() => {
                  setFeedMode("home");
                  mainScrollRef.current?.scrollTo({ top: 0 });
                }}
                className="btn-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink"
                aria-label="Volver a Inicio"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <AppMenuButton onOpen={onOpenMenu} />
            )}

            <h1 className="truncate text-[24px] font-bold leading-none tracking-tight text-ink">
              {feedMode === "for-you" ? "Para ti" : "Inicio"}
            </h1>
          </div>

          <div className="flex items-center gap-1">
            {feedMode === "home" && (
              <button
                type="button"
                onClick={() => {
                  if (searchOpen && searchInput) setSearchInput("");
                  setSearchOpen((v) => !v);
                }}
                className={`btn-icon flex h-10 w-10 items-center justify-center rounded-full ${
                  searchOpen || searchInput ? "bg-surface text-brand" : "text-ink-muted"
                }`}
                aria-label="Buscar libros"
              >
                <Search className="h-[18px] w-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={onCycleTheme}
              className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-ink-muted"
              aria-label="Cambiar tema (Claro, Sepia, Oscuro, Tinta)"
            >
              {theme === "oled" ? (
                <Moon className="h-[18px] w-[18px]" />
              ) : theme === "sepia" ? (
                <BookMarked className="h-[18px] w-[18px]" />
              ) : theme === "eink" ? (
                <Feather className="h-[18px] w-[18px]" />
              ) : (
                <Sun className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {feedMode === "home" && (searchOpen || searchInput) && (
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
                  onGoExplore(searchInput.trim());
                }}
                className="mt-3 pb-1"
              >
                <div className="flex items-center gap-2 rounded-full border border-border bg-surface-raised px-3.5 py-2.5 transition-colors focus-within:border-brand">
                  <Search className="h-4 w-4 shrink-0 text-ink-subtle" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Buscar títulos, autores o géneros…"
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput("")}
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
      </header>

      <main
        ref={mainScrollRef}
        className="animate-view-enter flex-1 overflow-y-auto px-4 pb-24"
      >
        <PullToRefresh
          scrollRef={mainScrollRef}
          onRefresh={async () => {
            await loadInitialFeed(true);
            haptic("selection");
          }}
        >
        <div className="mx-auto max-w-2xl space-y-6 pt-3">
          <DownloadBanner
            downloads={downloads}
            onDismiss={onDismissDownload}
            onOpenBook={onOpenBook}
          />

          {feedMode === "for-you" ? (
            <div className="space-y-3">
              {(profile.topAuthors.length > 0 || profile.topGenres.length > 0) && (
                <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                  {profile.topAuthors.slice(0, 3).map((a) => (
                    <span
                      key={a.name}
                      className="shrink-0 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand"
                    >
                      {a.name}
                    </span>
                  ))}
                  {profile.topGenres.slice(0, 3).map((g) => (
                    <span
                      key={g.id}
                      className="shrink-0 rounded-full border border-border bg-surface-raised px-3 py-1 text-xs font-medium text-ink-muted"
                    >
                      {g.label}
                    </span>
                  ))}
                </div>
              )}

              {loadingInitial && recommendations.length === 0 ? (
                <RowSkeletons count={5} />
              ) : (
                recommendations.map((item, idx) => (
                  <RemoteBookRow
                    key={`fy-${item.book.sourceId}-${idx}`}
                    book={item.book}
                    downloadStage={getDownloadForBook(item.book)?.stage}
                    onSelect={setSelectedBook}
                    onDownload={onDownload}
                  />
                ))
              )}
            </div>
          ) : (
            <>
              {/* Sección 1: Para ti */}
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                      Para ti
                    </h2>
                    <p className="truncate text-xs text-ink-muted">
                      {profile.summaryText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedMode("for-you");
                      mainScrollRef.current?.scrollTo({ top: 0 });
                    }}
                    className="shrink-0 text-xs font-semibold text-brand active:opacity-70"
                  >
                    Ver todo
                  </button>
                </div>

                {loadingInitial && topCarousel.length === 0 ? (
                  <CarouselSkeleton count={4} cardWidth="w-[114px]" />
                ) : (
                  <div className="no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1">
                    {topCarousel.map((item, idx) => (
                      <motion.button
                        key={`home-p-${item.book.sourceId}-${idx}`}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={{ duration: 0.09 }}
                        onClick={() => setSelectedBook(item.book)}
                        className="w-[114px] shrink-0 text-left"
                      >
                        <BookCover
                          title={item.book.title}
                          author={item.book.author}
                          format={item.book.format}
                          coverPath={item.book.coverUrl}
                          size="grid"
                        />
                        <p className="mt-2 line-clamp-1 text-xs font-semibold text-ink">
                          {item.book.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                          {item.book.author || "Dominio público"}
                        </p>
                      </motion.button>
                    ))}
                  </div>
                )}
              </section>

              {/* Sección 2: Categorías destacadas */}
              <section className="space-y-3">
                <div>
                  <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                    Categorías destacadas
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Explora los mejores libros por género
                  </p>
                </div>

                <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                  {HOME_CATEGORIES.map((cat) => (
                    <motion.button
                      key={cat.id}
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      transition={{ duration: 0.09 }}
                      onClick={() => onGoExplore(cat.query)}
                      className={`eink-monochrome relative flex h-[92px] w-[172px] shrink-0 flex-col justify-between overflow-hidden rounded-[var(--radius-card)] border border-border p-3.5 text-left ${cat.accentBg}`}
                    >
                      <div className="relative z-10">
                        <p className="text-sm font-bold text-ink">{cat.label}</p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          {cat.subtitle}
                        </p>
                      </div>
                      <span className="relative z-10 inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
                        Explorar <ArrowRight className="h-3 w-3" />
                      </span>
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -bottom-3 -right-2 h-16 w-12 rotate-12 rounded-md opacity-20 ${cat.accentDot}`}
                      />
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -bottom-4 right-5 h-14 w-10 -rotate-6 rounded-md opacity-15 ${cat.accentDot}`}
                      />
                    </motion.button>
                  ))}
                </div>
              </section>

              {/* Sección 3: Banner destacado en verde del logo */}
              <section>
                {activeBook ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.09 }}
                    onClick={() => onOpenBook(activeBook.id)}
                    className="relative flex w-full items-center justify-between gap-4 overflow-hidden rounded-[var(--radius-card)] bg-brand p-4 text-left text-brand-fg shadow-[var(--shadow-pill)]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                        <BookOpen className="h-3 w-3" />
                        Sigue leyendo
                      </span>
                      <h3 className="line-clamp-1 text-base font-bold leading-snug">
                        {activeBook.title}
                      </h3>
                      <p className="tabular-nums text-xs opacity-85">
                        {Math.round(activeBook.progress * 100)}% leído · Cap.{" "}
                        {activeBook.currentChapter + 1} de{" "}
                        {Math.max(1, activeBook.totalChapters)}
                      </p>
                    </div>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
                      <ArrowRight className="h-5 w-5" />
                    </span>
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.09 }}
                    onClick={() => onGoExplore("")}
                    className="relative flex w-full items-center justify-between gap-4 overflow-hidden rounded-[var(--radius-card)] bg-brand p-4 text-left text-brand-fg shadow-[var(--shadow-pill)]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                        <Sparkles className="h-3 w-3" />
                        Catálogo gratuito
                      </span>
                      <h3 className="text-base font-bold leading-snug">
                        Miles de clásicos listos para leer
                      </h3>
                      <p className="text-xs opacity-85">
                        Descarga EPUB gratis directo a tu biblioteca
                      </p>
                    </div>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
                      <ArrowRight className="h-5 w-5" />
                    </span>
                  </motion.button>
                )}
              </section>

              {/* Sección 4: Afinidad con tu lectura */}
              {(loadingInitial || secondCarousel.length > 0) && (
                <section className="space-y-3">
                  <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                        Afinidad con tu lectura
                      </h2>
                      <p className="truncate text-xs text-ink-muted">
                        Autores y temas similares a tu biblioteca
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFeedMode("for-you");
                        mainScrollRef.current?.scrollTo({ top: 0 });
                      }}
                      className="shrink-0 text-xs font-semibold text-brand active:opacity-70"
                    >
                      Ver todo
                    </button>
                  </div>

                  {loadingInitial && secondCarousel.length === 0 ? (
                    <CarouselSkeleton count={3} cardWidth="w-[126px]" />
                  ) : (
                    <div className="no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1">
                      {secondCarousel.map((item, idx) => (
                        <motion.button
                          key={`home-s-${item.book.sourceId}-${idx}`}
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={{ duration: 0.09 }}
                          onClick={() => setSelectedBook(item.book)}
                          className="w-[126px] shrink-0 text-left"
                        >
                          <BookCover
                            title={item.book.title}
                            author={item.book.author}
                            format={item.book.format}
                            coverPath={item.book.coverUrl}
                            size="grid"
                          />
                          <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
                            {item.book.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                            {item.book.author || "Dominio público"}
                          </p>
                        </motion.button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Sección 5: Feed continuo infinito */}
              {streamItems.length > 0 && (
                <section className="space-y-1 pt-1">
                  <div className="pb-1">
                    <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                      Seguir descubriendo
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Selección continua según tu perfil lector
                    </p>
                  </div>
                  {streamItems.map((item, idx) => (
                    <RemoteBookRow
                      key={`stream-${item.book.sourceId}-${idx}`}
                      book={item.book}
                      downloadStage={getDownloadForBook(item.book)?.stage}
                      onSelect={setSelectedBook}
                      onDownload={onDownload}
                    />
                  ))}
                </section>
              )}
            </>
          )}

          {/* Sentinela de scroll infinito con Skeletons limpios */}
          {hasMore && (
            <div ref={sentinelRef} className="py-2">
              {loadingMore && <RowSkeletons count={3} />}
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
    </div>
  );
}
