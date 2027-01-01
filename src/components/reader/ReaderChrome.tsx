import {
  ArrowLeft,
  Bookmark,
  Highlighter,
  List,
  Search,
  Type,
} from "lucide-react";

interface ReaderChromeProps {
  visible: boolean;
  bookTitle: string;
  chapterTitle: string;
  chapterIndex: number;
  totalChapters: number;
  pageIndex: number;
  pageCount: number;
  progress: number;
  isPdf: boolean;
  onBack: () => void;
  onAddBookmark: () => void;
  onOpenSearch: () => void;
  onOpenToc: () => void;
  onOpenAnnotations: () => void;
  onOpenAppearance: () => void;
  onOpenOriginalPdf?: () => void;
  onSeekChapter: (chapterIndex: number) => void;
}

export function ReaderChrome({
  visible,
  bookTitle,
  chapterTitle,
  chapterIndex,
  totalChapters,
  pageIndex,
  pageCount,
  progress,
  isPdf,
  onBack,
  onAddBookmark,
  onOpenSearch,
  onOpenToc,
  onOpenAnnotations,
  onOpenAppearance,
  onOpenOriginalPdf,
  onSeekChapter,
}: ReaderChromeProps) {
  if (!visible) {
    return (
      <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 flex items-center justify-between px-4 pb-2 pt-1 text-[10px] text-muted safe-bottom">
        <span className="max-w-[60%] truncate">{chapterTitle}</span>
        <span>
          {pageIndex + 1}/{pageCount} · {Math.round(progress * 100)}%
        </span>
      </div>
    );
  }

  return (
    <>
      <header className="fixed left-0 right-0 top-0 z-40 border-b border-line bg-elevated safe-top">
        <div className="flex h-12 items-center gap-1 px-2">
          <button
            type="button"
            onClick={onBack}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Volver a biblioteca"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-fg">{bookTitle}</p>
            <p className="truncate text-[11px] text-muted">{chapterTitle}</p>
          </div>
          {isPdf && onOpenOriginalPdf && (
            <button
              type="button"
              onClick={onOpenOriginalPdf}
              className="rounded-md border border-line px-2 py-1 text-[10px] font-medium text-fg"
            >
              Original
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Buscar en libro"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onAddBookmark}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Añadir marcador"
          >
            <Bookmark className="h-4 w-4" />
          </button>
        </div>
      </header>

      <footer className="fixed bottom-0 left-0 right-0 z-40 border-t border-line bg-elevated safe-bottom">
        <div className="space-y-2 px-4 pt-3 pb-2">
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span>
              Cap. {chapterIndex + 1} / {totalChapters}
            </span>
            <span>
              Pág. {pageIndex + 1} / {pageCount} · {Math.round(progress * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalChapters - 1)}
            value={chapterIndex}
            onChange={(e) => onSeekChapter(Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
            aria-label="Cambiar capítulo"
          />
          <div className="flex items-center justify-around pt-1">
            <button
              type="button"
              onClick={onOpenToc}
              className="flex flex-col items-center gap-1 px-3 py-1.5 text-[11px] text-fg"
            >
              <List className="h-5 w-5" />
              <span>Índice</span>
            </button>
            <button
              type="button"
              onClick={onOpenAnnotations}
              className="flex flex-col items-center gap-1 px-3 py-1.5 text-[11px] text-fg"
            >
              <Highlighter className="h-5 w-5" />
              <span>Notas</span>
            </button>
            <button
              type="button"
              onClick={onOpenAppearance}
              className="flex flex-col items-center gap-1 px-3 py-1.5 text-[11px] text-fg"
            >
              <Type className="h-5 w-5" />
              <span>Apariencia</span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
