import {
  ArrowLeft,
  Bookmark,
  FileText,
  Highlighter,
  List,
  Search,
  Type,
  Volume2,
} from "lucide-react";

interface ReaderChromeProps {
  visible: boolean;
  bookTitle: string;
  chapterTitle: string;
  chapterIndex: number;
  totalChapters: number;
  globalPage: number;
  totalPages: number;
  progress: number;
  isPdf: boolean;
  onBack: () => void;
  onAddBookmark: () => void;
  onOpenSearch: () => void;
  onOpenToc: () => void;
  onOpenAnnotations: () => void;
  onOpenAppearance: () => void;
  onOpenOriginalPdf?: () => void;
  onSeekPage: (globalPage: number) => void;
  onStartTts?: () => void;
}

export function ReaderChrome({
  visible,
  bookTitle,
  chapterTitle,
  chapterIndex,
  totalChapters,
  globalPage,
  totalPages,
  progress,
  isPdf,
  onBack,
  onAddBookmark,
  onOpenSearch,
  onOpenToc,
  onOpenAnnotations,
  onOpenAppearance,
  onOpenOriginalPdf,
  onSeekPage,
  onStartTts,
}: ReaderChromeProps) {
  return (
    <>
      {/* Minimal passive footer when HUD is hidden */}
      <div
        className={`pointer-events-none fixed bottom-0 left-0 right-0 z-20 flex items-center justify-between px-5 pb-2.5 pt-1 text-[11px] text-muted transition-opacity duration-200 safe-bottom ${
          visible ? "opacity-0" : "opacity-85"
        }`}
      >
        <span className="max-w-[62%] truncate font-medium">{chapterTitle}</span>
        <span className="tabular-nums">
          Pág. {globalPage} / {totalPages} · {Math.round(progress * 100)}%
        </span>
      </div>

      {/* Smooth sliding top bar */}
      <header
        className={`eink-chrome-bar fixed left-0 right-0 top-0 z-40 border-b border-line bg-elevated transition-all duration-200 ease-out safe-top ${
          visible
            ? "eink-ink-appear translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-full opacity-0"
        }`}
      >
        <div className="flex h-13 items-center gap-1.5 px-2.5">
          <button
            type="button"
            onClick={onBack}
            className="btn-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Volver a biblioteca"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="font-editorial truncate text-sm font-bold text-fg">
              {bookTitle}
            </p>
            <p className="truncate text-[11px] text-muted">{chapterTitle}</p>
          </div>
          {isPdf && onOpenOriginalPdf && (
            <button
              type="button"
              onClick={onOpenOriginalPdf}
              className="flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-fg transition-transform active:scale-95"
            >
              <FileText className="h-3.5 w-3.5 text-brand" />
              <span>Original</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSearch}
            className="btn-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Buscar en libro"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onAddBookmark}
            className="btn-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg"
            aria-label="Añadir marcador"
          >
            <Bookmark className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Smooth sliding bottom bar */}
      <footer
        className={`eink-chrome-bar fixed bottom-0 left-0 right-0 z-40 border-t border-line bg-elevated transition-all duration-200 ease-out safe-bottom ${
          visible
            ? "eink-ink-appear translate-y-0 opacity-100"
            : "pointer-events-none translate-y-full opacity-0"
        }`}
      >
        <div className="space-y-2.5 px-5 pt-3.5 pb-2.5">
          <div className="tabular-nums flex items-center justify-between text-[11px] text-muted">
            <span>
              Capítulo {chapterIndex + 1} de {totalChapters}
            </span>
            <span className="font-medium text-fg">
              Pág. {globalPage} / {totalPages} · {Math.round(progress * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={Math.max(1, totalPages)}
            value={Math.min(Math.max(1, globalPage), Math.max(1, totalPages))}
            onChange={(e) => onSeekPage(Number(e.target.value))}
            className="tomo-range w-full"
            aria-label="Cambiar página"
          />
          <div className="grid grid-cols-4 gap-1 pt-0.5">
            <button
              type="button"
              onClick={onOpenToc}
              className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-fg transition-colors hover:bg-surface active:scale-95"
            >
              <List className="h-4 w-4" />
              <span>Índice</span>
            </button>
            <button
              type="button"
              onClick={onOpenAnnotations}
              className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-fg transition-colors hover:bg-surface active:scale-95"
            >
              <Highlighter className="h-4 w-4" />
              <span>Notas</span>
            </button>
            <button
              type="button"
              onClick={onStartTts}
              className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-fg transition-colors hover:bg-surface active:scale-95"
            >
              <Volume2 className="h-4 w-4" />
              <span>Escuchar</span>
            </button>
            <button
              type="button"
              onClick={onOpenAppearance}
              className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-fg transition-colors hover:bg-surface active:scale-95"
            >
              <Type className="h-4 w-4" />
              <span>Apariencia</span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
