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
    <div className="space-y-2 pt-3">
      {downloads.map((dl) => {
        const pct =
          dl.totalBytes && dl.totalBytes > 0
            ? Math.min(100, Math.round((dl.bytesDownloaded / dl.totalBytes) * 100))
            : null;
        const isImport = dl.downloadId.startsWith("import-");

        return (
          <div
            key={dl.downloadId}
            className="animate-view-enter overflow-hidden rounded-2xl border border-line bg-elevated px-3.5 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2.5">
              {dl.stage === "ready" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-brand" />
              ) : dl.stage === "error" ? (
                <XCircle className="h-4 w-4 shrink-0 text-[var(--danger)]" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-fg">{dl.title}</p>
                <p className="text-[11px] text-muted">
                  {dl.stage === "downloading"
                    ? `Descargando… ${formatBytes(dl.bytesDownloaded)}${
                        pct !== null ? ` (${pct}%)` : ""
                      }`
                    : dl.stage === "processing"
                    ? isImport
                      ? "Procesando en segundo plano… Puedes seguir leyendo"
                      : "Procesando e indexando en segundo plano…"
                    : dl.stage === "ready"
                    ? "Listo en tu biblioteca"
                    : dl.error || "Error al procesar"}
                </p>
              </div>
              {dl.stage === "ready" && dl.bookId && onOpenBook && (
                <button
                  type="button"
                  onClick={() => onOpenBook(dl.bookId!)}
                  className="btn-primary rounded-full px-3.5 py-1 text-[11px] font-semibold"
                >
                  Leer
                </button>
              )}
              {(dl.stage === "ready" || dl.stage === "error") && (
                <button
                  type="button"
                  onClick={() => onDismiss(dl.downloadId)}
                  className="btn-icon flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-fg"
                  aria-label="Ocultar"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {dl.stage === "downloading" && pct !== null && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full bg-brand transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}

            {dl.stage === "processing" && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-surface">
                <div className="animate-loading-bar h-full w-2/5 bg-brand" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
