import { motion } from "framer-motion";
import { Quote } from "lucide-react";
import type { Highlight } from "../../types/annotation";
import type { BookSummary } from "../../types/book";

interface ReadingEchoCardProps {
  book: BookSummary;
  highlight: Highlight;
  onJump: () => void;
}

export function ReadingEchoCard({ book, highlight, onJump }: ReadingEchoCardProps) {
  return (
    <motion.button
      type="button"
      onClick={onJump}
      whileTap={{ scale: 0.985 }}
      transition={{ duration: 0.09 }}
      className="group relative w-full overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-raised p-4 text-left shadow-[var(--shadow-sheet)] transition-colors hover:border-border-strong"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-3 left-0 w-[3.5px] rounded-r-full bg-honey"
      />
      <div className="pl-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-subtle">
            <Quote className="h-3 w-3 text-honey" />
            Eco de lectura
          </span>
          <span className="tabular-nums text-[11px] font-medium uppercase text-ink-subtle">
            Cap. {highlight.chapterIndex + 1} · {book.format}
          </span>
        </div>

        <p className="font-editorial line-clamp-3 text-[15px] italic leading-relaxed text-ink">
          “{highlight.selectedText.trim()}”
        </p>

        <p className="mt-2 truncate text-[11px] font-medium text-ink-muted">
          {book.title}
          {highlight.note ? ` · ${highlight.note}` : ""}
        </p>
      </div>
    </motion.button>
  );
}
