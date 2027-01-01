import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/ipc";
import { SnippetText } from "../../lib/snippet";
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
  const seqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      seqRef.current += 1;
      setHits([]);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const seq = ++seqRef.current;
      setSearching(true);
      api
        .searchInBook(bookId, q, 50)
        .then((res) => {
          if (seq === seqRef.current) setHits(res);
        })
        .catch(() => {
          if (seq === seqRef.current) setHits([]);
        })
        .finally(() => {
          if (seq === seqRef.current) setSearching(false);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, bookId, query]);

  return (
    <BottomSheet open={open} onClose={onClose} title="Buscar en el libro">
      <div className="mb-3 flex items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2 focus-within:border-[var(--brand)]">
        <Search className="h-4 w-4 shrink-0 text-muted" />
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
                className="w-full py-3 text-left transition-opacity active:opacity-75"
              >
                <p className="text-[11px] font-medium text-muted">
                  Cap. {hit.chapterIndex + 1} · {hit.chapterTitle}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-fg">
                  <SnippetText text={hit.snippet} />
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
