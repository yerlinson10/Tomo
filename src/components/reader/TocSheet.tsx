import type { ChapterMeta } from "../../types/book";
import { BottomSheet } from "../layout/BottomSheet";

interface TocSheetProps {
  open: boolean;
  onClose: () => void;
  toc: ChapterMeta[];
  currentChapter: number;
  onSelectChapter: (chapterIndex: number) => void;
}

export function TocSheet({
  open,
  onClose,
  toc,
  currentChapter,
  onSelectChapter,
}: TocSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Tabla de contenidos">
      <ul className="divide-y divide-[var(--border)]">
        {toc.map((ch) => {
          const active = ch.chapterIndex === currentChapter;
          return (
            <li key={ch.chapterIndex}>
              <button
                type="button"
                onClick={() => {
                  onSelectChapter(ch.chapterIndex);
                  onClose();
                }}
                className={`flex w-full items-center justify-between py-3 text-left text-sm ${
                  active ? "font-semibold text-fg" : "text-muted"
                }`}
              >
                <span className="truncate pr-3">{ch.title}</span>
                <span className="shrink-0 text-[11px]">{ch.chapterIndex + 1}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </BottomSheet>
  );
}
