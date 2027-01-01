import { ArrowLeft, ChevronRight, Search, Settings2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/ipc";
import type {
  DownloadProgressEvent,
  OpdsCatalog,
  OpdsFeedResult,
  RemoteBook,
} from "../../types/catalog";
import { DownloadBanner } from "../library/DownloadBanner";
import { OpdsManagerSheet } from "./OpdsManagerSheet";
import { RemoteBookRow } from "./RemoteBookRow";

type ExploreSource = "all" | "gutendex" | "openlibrary" | "opds";

const QUICK_TOPICS = [
  { label: "Populares", query: "" },
  { label: "Español", query: "cervantes" },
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
  const [query, setQuery] = useState("");
  const [books, setBooks] = useState<RemoteBook[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [catalogs, setCatalogs] = useState<OpdsCatalog[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeedResult | null>(null);
  const [opdsHistory, setOpdsHistory] = useState<string[]>([]);
  const initializedRef = useRef(false);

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

  const runSearch = useCallback(
    async (src: ExploreSource, q: string, p: number) => {
      if (src === "opds") return;
      setLoading(true);
      setError(null);
      try {
        const res =
          src === "all"
            ? await api.searchRemoteBooks(q, p)
            : src === "gutendex"
            ? await api.searchGutendex(q, p)
            : await api.searchOpenLibrary(q, p);
        setBooks((prev) => (p > 1 ? [...prev, ...res.results] : res.results));
        setHasNext(res.hasNext);
        setPage(p);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Auto-load popular books on first mount so Explore is immediately useful
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void runSearch("all", "", 1);
  }, [runSearch]);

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

  const handleSelectSource = (next: ExploreSource) => {
    setSource(next);
    setError(null);
    if (next !== "opds") {
      void runSearch(next, query, 1);
    }
  };

  const getDownloadStage = (title: string) =>
    downloads.find((d) => d.title === title)?.stage;

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line px-4 pb-3 pt-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Explorar</h1>
            <p className="text-[11px] text-muted">
              Project Gutenberg · Open Library · OPDS
            </p>
          </div>
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-fg"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>OPDS</span>
          </button>
        </div>

        <div className="no-scrollbar mx-auto mt-3 flex max-w-2xl gap-1.5 overflow-x-auto">
          {(
            [
              ["all", "Todas"],
              ["gutendex", "Gutenberg"],
              ["openlibrary", "Open Library"],
              ["opds", "Catálogos OPDS"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectSource(id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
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
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(source, query, 1);
              }}
              className="mx-auto mt-2.5 flex max-w-2xl items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2"
            >
              <Search className="h-4 w-4 shrink-0 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar título, autor o tema…"
                className="w-full bg-transparent text-xs text-fg outline-none placeholder:text-muted"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    void runSearch(source, "", 1);
                  }}
                  className="text-muted hover:text-fg"
                  aria-label="Limpiar búsqueda"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="rounded-lg bg-accent px-3 py-1 text-[11px] font-medium"
              >
                Buscar
              </button>
            </form>

            <div className="no-scrollbar mx-auto mt-2 flex max-w-2xl gap-1.5 overflow-x-auto">
              {QUICK_TOPICS.map((topic) => (
                <button
                  key={topic.label}
                  type="button"
                  onClick={() => {
                    setQuery(topic.query);
                    void runSearch(source, topic.query, 1);
                  }}
                  className="shrink-0 rounded-md border border-line bg-app px-2.5 py-1 text-[11px] text-muted hover:text-fg"
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </>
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

          {loading && books.length === 0 && !opdsFeed ? (
            <div className="space-y-3 py-4">
              {Array.from({ length: 5 }, (_, i) => (
                <div
                  key={i}
                  className="flex animate-pulse items-center gap-3.5 border-b border-line py-3"
                >
                  <div className="h-16 w-11 rounded bg-surface" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-3/4 rounded bg-surface" />
                    <div className="h-3 w-1/2 rounded bg-surface" />
                  </div>
                </div>
              ))}
            </div>
          ) : source !== "opds" ? (
            <>
              {books.length === 0 ? (
                <p className="py-12 text-center text-xs text-muted">
                  Sin resultados para “{query}”. Prueba con otro término o autor.
                </p>
              ) : (
                <div>
                  {books.map((b, idx) => (
                    <RemoteBookRow
                      key={`${b.sourceId}-${idx}`}
                      book={b}
                      downloadStage={getDownloadStage(b.title)}
                      onDownload={onDownload}
                    />
                  ))}
                  {hasNext && (
                    <div className="py-5 text-center">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void runSearch(source, query, page + 1)}
                        className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-medium disabled:opacity-50"
                      >
                        {loading ? "Cargando…" : "Cargar más resultados"}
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
                  downloadStage={getDownloadStage(b.title)}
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
