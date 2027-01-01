import { Volume2 } from "lucide-react";
import type { DictionaryEntry } from "../../types/book";
import { BottomSheet } from "../layout/BottomSheet";

interface DictionarySheetProps {
  open: boolean;
  query: string;
  loading: boolean;
  entry: DictionaryEntry | null;
  error: string | null;
  onClose: () => void;
  onSpeak?: () => void;
}

export function DictionarySheet({
  open,
  query,
  loading,
  entry,
  error,
  onClose,
  onSpeak,
}: DictionarySheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Diccionario">
      <div className="space-y-3 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-bold text-fg">{entry?.word || query}</p>
            {entry && (
              <p className="text-[11px] text-muted">
                {entry.language.toUpperCase()} · {sourceLabel(entry.source)}
              </p>
            )}
          </div>
          {onSpeak && (
            <button
              type="button"
              onClick={onSpeak}
              className="btn-soft flex h-10 w-10 items-center justify-center rounded-full"
              aria-label="Escuchar palabra"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-muted">Buscando definición…</p>
        ) : error ? (
          <p className="text-xs text-[var(--danger)]">{error}</p>
        ) : !entry ? (
          <p className="text-sm leading-relaxed text-muted">
            No encontré “{query}”. Si estás sin internet, descarga un diccionario en Ajustes.
          </p>
        ) : (
          <ol className="space-y-3">
            {entry.senses.map((sense, i) => (
              <li key={`${sense.definition}-${i}`} className="text-sm leading-relaxed text-fg">
                <span className="mr-2 text-xs font-semibold text-muted">{i + 1}.</span>
                {sense.pos && (
                  <span className="mr-1.5 text-xs italic text-muted">{sense.pos}</span>
                )}
                {sense.definition}
              </li>
            ))}
          </ol>
        )}
      </div>
    </BottomSheet>
  );
}

function sourceLabel(source: string): string {
  if (source.startsWith("wiktionary")) return "Wikcionario";
  if (source.startsWith("pack-es-en")) return "Diccionario ES→EN";
  if (source.startsWith("pack-en-es")) return "Diccionario EN→ES";
  return "Guardado";
}
