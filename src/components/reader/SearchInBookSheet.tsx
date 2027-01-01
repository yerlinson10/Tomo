import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/ipc";
import type { SearchHit } from "../../types/book";
import { BottomSheet } from "../layout/BottomSheet";

interface SearchInBookSheetProps {
  open: boolean;
  onClose: () => void;
  bookId: string;
  onJump: (chapterIndex: number, charOffset: number) => void;
}

export function SearchInBookSheet({
  open,
  onClose,
  bookId,
  onJump,
}: SearchInBookSheetProps) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchInBook(bookId, q, 50)
        .then(setHits)
        .catch(() => setHits([]))
        .finally(() => setSearching(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, bookId, query]);

  return (
    <BottomSheet open={open} onClose={onClose} title="Buscar en el libro">
      <div className="mb-3 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
        <Search className="h-4 w-4 text-muted" />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar palabra o frase…"
          className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          autoFocus
        />
      </div>

      {searching ? (
        <p className="py-6 text-center text-xs text-muted">Buscando…</p>
      ) : query.trim() && hits.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">Sin resultados.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {hits.map((hit, idx) => (
            <li key={`${hit.chapterIndex}-${hit.matchOffset}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  onJump(hit.chapterIndex, hit.matchOffset);
                  onClose();
                }}
                className="w-full py-3 text-left"
              >
                <p className="text-[11px] font-medium text-muted">
                  Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                </p>
                <p
                  className="mt-0.5 text-xs leading-relaxed text-fg [&_mark]:bg-[var(--hl-yellow)] [&_mark]:text-inherit"
                  dangerouslySetInnerHTML={{ __html: hit.snippet }}
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
