import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import type { DownloadProgressEvent } from "../../types/catalog";

interface DownloadBannerProps {
  downloads: DownloadProgressEvent[];
  onDismiss: (id: string) => void;
  onOpenBook?: (bookId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadBanner({
  downloads,
  onDismiss,
  onOpenBook,
}: DownloadBannerProps) {
  if (downloads.length === 0) return null;

  return (
    <div className="space-y-2 py-2">
      {downloads.map((dl) => {
        const pct =
          dl.totalBytes && dl.totalBytes > 0
            ? Math.min(100, Math.round((dl.bytesDownloaded / dl.totalBytes) * 100))
            : null;
        return (
          <div
            key={dl.downloadId}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs"
          >
            <div className="flex items-center gap-2">
              {dl.stage === "ready" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-fg" />
              ) : dl.stage === "error" ? (
                <XCircle className="h-4 w-4 shrink-0 text-[var(--danger)]" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-fg">{dl.title}</p>
                <p className="text-[11px] text-muted">
                  {dl.stage === "downloading"
                    ? `Descargando… ${formatBytes(dl.bytesDownloaded)}${
                        pct !== null ? ` (${pct}%)` : ""
                      }`
                    : dl.stage === "processing"
                    ? "Procesando e indexando…"
                    : dl.stage === "ready"
                    ? "Listo en tu biblioteca"
                    : dl.error || "Error al descargar"}
                </p>
              </div>
              {dl.stage === "ready" && dl.bookId && onOpenBook && (
                <button
                  type="button"
                  onClick={() => onOpenBook(dl.bookId!)}
                  className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium"
                >
                  Leer
                </button>
              )}
              {(dl.stage === "ready" || dl.stage === "error") && (
                <button
                  type="button"
                  onClick={() => onDismiss(dl.downloadId)}
                  className="text-muted hover:text-fg"
                  aria-label="Ocultar"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {dl.stage === "downloading" && pct !== null && (
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-app">
                <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
