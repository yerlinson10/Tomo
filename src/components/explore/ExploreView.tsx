import { ChevronRight, Search, Settings2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
  const [source, setSource] = useState<"gutendex" | "opds">("gutendex");
  const [query, setQuery] = useState("");
  const [books, setBooks] = useState<RemoteBook[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [catalogs, setCatalogs] = useState<OpdsCatalog[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeedResult | null>(null);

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

  const runGutendex = useCallback(async (q: string, p: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchGutendex(q, p);
      setBooks(res.results);
      setHasNext(res.hasNext);
      setPage(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const openOpdsFeed = useCallback(async (url: string) => {
    setSource("opds");
    setLoading(true);
    setError(null);
    try {
      const feed = await api.fetchOpdsFeed(url);
      setOpdsFeed(feed);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line px-4 pb-3 pt-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <h1 className="text-lg font-semibold tracking-tight">Explorar</h1>
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-fg"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>OPDS</span>
          </button>
        </div>

        <div className="mx-auto mt-3 flex max-w-2xl gap-2">
          <button
            type="button"
            onClick={() => setSource("gutendex")}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${
              source === "gutendex"
                ? "bg-accent border-transparent"
                : "border-line bg-surface text-muted"
            }`}
          >
            Gutendex
          </button>
          <button
            type="button"
            onClick={() => setSource("opds")}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${
              source === "opds"
                ? "bg-accent border-transparent"
                : "border-line bg-surface text-muted"
            }`}
          >
            OPDS ({catalogs.length})
          </button>
        </div>

        {source === "gutendex" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runGutendex(query, 1);
            }}
            className="mx-auto mt-2.5 flex max-w-2xl items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2"
          >
            <Search className="h-4 w-4 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en Project Gutenberg…"
              className="w-full bg-transparent text-xs text-fg outline-none placeholder:text-muted"
            />
            <button
              type="submit"
              className="rounded bg-accent px-2.5 py-1 text-[11px] font-medium"
            >
              Buscar
            </button>
          </form>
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
            <div className="my-3 rounded-lg border border-[var(--danger)] px-3 py-2 text-xs text-[var(--danger)]">
              {error}
            </div>
          )}

          {loading ? (
            <p className="py-12 text-center text-xs text-muted">Cargando…</p>
          ) : source === "gutendex" ? (
            <>
              {books.length === 0 ? (
                <p className="py-12 text-center text-xs text-muted">
                  Busca por título o autor en Gutendex (dominio público).
                </p>
              ) : (
                <div>
                  {books.map((b) => (
                    <RemoteBookRow
                      key={b.sourceId}
                      book={b}
                      onDownload={onDownload}
                    />
                  ))}
                  {hasNext && (
                    <div className="py-4 text-center">
                      <button
                        type="button"
                        onClick={() => void runGutendex(query, page + 1)}
                        className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-medium"
                      >
                        Siguiente página
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : opdsFeed ? (
            <div>
              <h2 className="py-2 text-xs font-semibold uppercase tracking-wide text-muted">
                {opdsFeed.title}
              </h2>
              {opdsFeed.navLinks.map((nav) => (
                <button
                  key={nav.url}
                  type="button"
                  onClick={() => void openOpdsFeed(nav.url)}
                  className="flex w-full items-center justify-between border-b border-line py-3 text-left text-sm font-medium text-fg"
                >
                  <span className="truncate">{nav.title}</span>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
              ))}
              {opdsFeed.books.map((b) => (
                <RemoteBookRow
                  key={b.sourceId}
                  book={b}
                  onDownload={onDownload}
                />
              ))}
            </div>
          ) : catalogs.length === 0 ? (
            <p className="py-12 text-center text-xs text-muted">
              Pulsa “OPDS” arriba para añadir tu primer catálogo.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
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
                    <p className="truncate text-[11px] text-muted">{cat.url}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
              ))}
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
