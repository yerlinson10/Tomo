import { BookOpen, Calendar, Check, Download, Globe, Loader2 } from "lucide-react";
import type { DownloadProgressEvent, RemoteBook } from "../../types/catalog";
import { BottomSheet } from "../layout/BottomSheet";
import { BookCover } from "../library/BookCard";

interface RemoteBookDetailSheetProps {
  book: RemoteBook | null;
  download?: DownloadProgressEvent;
  existingBookId?: string | null;
  onClose: () => void;
  onDownload: (book: RemoteBook) => void;
  onOpenBook: (bookId: string) => void;
}

const LANG_NAMES: Record<string, string> = {
  es: "Español",
  en: "Inglés",
  fr: "Francés",
  pt: "Portugués",
  de: "Alemán",
  it: "Italiano",
};

function sourceDisplay(sourceId: string): string {
  if (sourceId.startsWith("gutendex:")) return "Project Gutenberg";
  if (sourceId.startsWith("openlibrary:")) return "Open Library";
  return "Catálogo OPDS";
}

export function RemoteBookDetailSheet({
  book,
  download,
  existingBookId,
  onClose,
  onDownload,
  onOpenBook,
}: RemoteBookDetailSheetProps) {
  const isDownloading =
    download?.stage === "downloading" || download?.stage === "processing";
  const resolvedBookId =
    existingBookId || (download?.stage === "ready" ? download.bookId : null);
  const isReady = Boolean(resolvedBookId);

  const pct =
    download?.totalBytes && download.totalBytes > 0
      ? Math.min(100, Math.round((download.bytesDownloaded / download.totalBytes) * 100))
      : null;

  return (
    <BottomSheet
      open={book !== null}
      onClose={onClose}
      title="Detalles del libro"
      maxHeightClass="max-h-[88vh]"
    >
      {book && (
        <div className="space-y-5 pb-3">
          {/* Editorial header */}
          <div className="flex gap-4">
            <BookCover
              title={book.title}
              author={book.author}
              format={book.format}
              coverPath={book.coverUrl}
              size="lg"
            />
            <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
              <div>
                <span className="inline-block rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
                  {sourceDisplay(book.sourceId)}
                </span>
                <h2 className="font-editorial mt-1.5 text-lg font-bold leading-snug text-fg">
                  {book.title}
                </h2>
                <p className="mt-1 text-xs font-medium text-muted">
                  {book.author || "Autor desconocido"}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 uppercase">
                  <BookOpen className="h-3 w-3" />
                  {book.format}
                </span>
                {book.language && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5">
                    <Globe className="h-3 w-3" />
                    {LANG_NAMES[book.language.toLowerCase()] ??
                      book.language.toUpperCase()}
                  </span>
                )}
                {book.publishYear && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 tabular-nums">
                    <Calendar className="h-3 w-3" />
                    {book.publishYear}
                  </span>
                )}
                {book.downloadCount ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 tabular-nums">
                    <Download className="h-3 w-3" />
                    {book.downloadCount.toLocaleString()}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Primary CTA */}
          {isReady && resolvedBookId ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBook(resolvedBookId);
              }}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold"
            >
              <Check className="h-4 w-4" />
              <span>Abrir en el lector</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => onDownload(book)}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold disabled:opacity-75"
            >
              {isDownloading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {download?.stage === "processing"
                      ? "Procesando e indexando…"
                      : pct !== null
                      ? `Descargando… ${pct}%`
                      : "Descargando…"}
                  </span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Descargar y guardar offline</span>
                </>
              )}
            </button>
          )}

          {/* Synopsis */}
          <div className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted">
              Sinopsis
            </h3>
            <p className="text-xs leading-relaxed text-fg">
              {book.description?.trim()
                ? book.description
                : "Edición digital de dominio público disponible para descarga directa y lectura offline en Tomo."}
            </p>
          </div>

          {/* Subjects / Genres */}
          {book.subjects && book.subjects.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted">
                Temas
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {book.subjects.map((sub) => (
                  <span
                    key={sub}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-muted"
                  >
                    {sub}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
