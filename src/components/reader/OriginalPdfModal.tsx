import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useAndroidBack } from "../../hooks/useAndroidBack";
import { api, resolveLocalAssetUrl } from "../../lib/ipc";

interface OriginalPdfModalProps {
  open: boolean;
  bookId: string;
  initialPage: number;
  onClose: () => void;
}

export function OriginalPdfModal({
  open,
  bookId,
  initialPage,
  onClose,
}: OriginalPdfModalProps) {
  const [pageNumber, setPageNumber] = useState(Math.max(1, initialPage));
  const [zoom, setZoom] = useState(1);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useAndroidBack(
    () => {
      onClose();
      return true;
    },
    open,
    60
  );

  useEffect(() => {
    if (open) {
      setPageNumber(Math.max(1, initialPage));
      setZoom(1);
    }
  }, [open, initialPage]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .renderPdfPage(bookId, pageNumber, 1080)
      .then((path) => {
        if (!active) return;
        setImageUrl(resolveLocalAssetUrl(path));
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : String(e));
        setImageUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, bookId, pageNumber]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Página original PDF"
    >
      <header className="flex items-center justify-between border-b border-white/15 px-3 py-2 safe-top">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Cerrar vista original"
          >
            <X className="h-5 w-5" />
          </button>
          <span className="text-sm font-medium">Página original {pageNumber}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Alejar"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Restablecer zoom"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Acercar"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center overflow-auto p-3">
        {loading ? (
          <p className="self-center text-xs text-white/70">Renderizando página…</p>
        ) : error ? (
          <p className="self-center text-center text-xs text-red-400">{error}</p>
        ) : imageUrl ? (
          <img
            src={imageUrl}
            alt={`Página ${pageNumber}`}
            className="max-w-none bg-white transition-transform"
            style={{ width: `${Math.round(zoom * 100)}%` }}
          />
        ) : null}
      </main>

      <footer className="flex items-center justify-center gap-6 border-t border-white/15 py-2.5 safe-bottom">
        <button
          type="button"
          disabled={pageNumber <= 1}
          onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 disabled:opacity-35"
          aria-label="Página anterior"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span className="text-xs font-medium">{pageNumber}</span>
        <button
          type="button"
          onClick={() => setPageNumber((p) => p + 1)}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25"
          aria-label="Página siguiente"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </footer>
    </div>
  );
}
