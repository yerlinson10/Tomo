import { open } from "@tauri-apps/plugin-dialog";
import { Plus } from "lucide-react";
import { useState } from "react";
import { LibraryGrid } from "../components/library/LibraryGrid";
import { useLibrary } from "../hooks/useLibrary";

interface LibraryPageProps {
  onOpenBook: (bookId: string) => void;
}

export function LibraryPage({ onOpenBook }: LibraryPageProps) {
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { books, loading, error, importFromUri, toggleFavorite, deleteBook } =
    useLibrary(onlyFavorites);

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
      setImporting(true);
      const name = selected.split(/[/\\]/).pop() ?? null;
      await importFromUri(selected, name);
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line px-4 pb-3 pt-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <h1 className="text-lg font-semibold tracking-tight">Tomo</h1>
          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImport()}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{importing ? "Importando…" : "Importar"}</span>
          </button>
        </div>
        <div className="mx-auto mt-3 flex max-w-2xl gap-2">
          <button
            type="button"
            onClick={() => setOnlyFavorites(false)}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${
              !onlyFavorites
                ? "bg-accent border-transparent"
                : "border-line bg-surface text-muted"
            }`}
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => setOnlyFavorites(true)}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${
              onlyFavorites
                ? "bg-accent border-transparent"
                : "border-line bg-surface text-muted"
            }`}
          >
            Favoritos
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl">
          {(error || statusError) && (
            <div className="my-3 rounded-lg border border-[var(--danger)] px-3 py-2 text-xs text-[var(--danger)]">
              {statusError || error}
            </div>
          )}
          {loading ? (
            <p className="py-12 text-center text-xs text-muted">Cargando…</p>
          ) : (
            <LibraryGrid
              books={books}
              onOpen={onOpenBook}
              onToggleFavorite={(id) => void toggleFavorite(id)}
              onDelete={(id) => {
                if (window.confirm("¿Eliminar este libro de la biblioteca?")) {
                  void deleteBook(id);
                }
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
