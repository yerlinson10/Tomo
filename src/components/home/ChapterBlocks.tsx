import { motion } from "framer-motion";

interface ChapterBlocksProps {
  totalChapters: number;
  currentChapter: number;
  progress: number;
  compact?: boolean;
}

export function ChapterBlocks({
  totalChapters,
  currentChapter,
  progress,
  compact = false,
}: ChapterBlocksProps) {
  const safeTotal = Math.max(1, totalChapters);
  const blockCount = Math.min(safeTotal, compact ? 8 : 14);
  const clampedProgress = Math.max(0, Math.min(1, progress));
  const exactMode = safeTotal <= blockCount;

  return (
    <div
      className={`flex w-full items-center ${compact ? "gap-1" : "gap-1.5"}`}
      role="progressbar"
      aria-valuenow={Math.round(clampedProgress * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: blockCount }).map((_, idx) => {
        let fill = 0;
        let isCurrent = false;

        if (exactMode) {
          if (idx < currentChapter || clampedProgress >= 0.99) {
            fill = 1;
          } else if (idx === currentChapter) {
            const chapterSpan = 1 / safeTotal;
            const localProgress =
              (clampedProgress - idx * chapterSpan) / Math.max(0.001, chapterSpan);
            fill = Math.max(0.18, Math.min(1, localProgress));
            isCurrent = true;
          }
        } else {
          const segStart = idx / blockCount;
          const segEnd = (idx + 1) / blockCount;
          if (clampedProgress >= segEnd) {
            fill = 1;
          } else if (clampedProgress > segStart) {
            fill = Math.max(0.18, (clampedProgress - segStart) / (segEnd - segStart));
            isCurrent = true;
          }
        }

        const heightClass = compact ? "h-1.5" : "h-2";
        const fillColor =
          fill >= 1 ? "bg-sage" : isCurrent ? "bg-terracotta" : "bg-transparent";

        return (
          <div
            key={idx}
            className={`relative flex-1 overflow-hidden rounded-[4px] bg-surface-sunken ${heightClass}`}
          >
            {fill > 0 && (
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: fill }}
                transition={{
                  type: "spring",
                  stiffness: 260,
                  damping: 26,
                  delay: idx * 0.015,
                }}
                style={{ transformOrigin: "left center" }}
                className={`h-full w-full rounded-[4px] ${fillColor}`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
