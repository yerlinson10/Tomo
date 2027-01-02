import { motion } from "framer-motion";
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import type { useReadingStats } from "../../hooks/useReadingStats";

type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface StampStripProps {
  summary: StatsSummary;
  onOpenProgress?: () => void;
}

const STAMP_ROTATIONS = [-2.5, 1.8, -1.4, 2.2, -2.0, 1.5, -1.8];

export function StampStrip({ summary, onOpenProgress }: StampStripProps) {
  const { weekDays, streak, todayMinutes, dailyGoalMinutes, goalProgress, goalCompleted } =
    summary;

  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(1, Math.max(0, goalProgress)));

  return (
    <motion.button
      type="button"
      onClick={onOpenProgress}
      whileTap={{ scale: 0.985 }}
      transition={{ duration: 0.09 }}
      className="w-full rounded-[var(--radius-card)] border border-border bg-surface-raised px-3.5 py-3 text-left transition-colors hover:border-border-strong"
      aria-label="Ver progreso de lectura semanal"
    >
      <div className="grid grid-cols-7 gap-1.5">
        {weekDays.map((day, idx) => {
          const rot = STAMP_ROTATIONS[idx % STAMP_ROTATIONS.length];
          const stamped = day.metGoal;
          const partial = !stamped && day.active;

          return (
            <div key={day.key} className="flex flex-col items-center gap-1.5">
              <span
                className={`text-[11px] font-medium ${
                  day.isToday ? "font-semibold text-terracotta" : "text-ink-subtle"
                }`}
              >
                {day.label}
              </span>

              <div className="relative flex h-9 w-9 items-center justify-center">
                {day.isToday && !stamped && (
                  <svg
                    className="pointer-events-none absolute inset-0 -rotate-90"
                    width="36"
                    height="36"
                    viewBox="0 0 36 36"
                    aria-hidden="true"
                  >
                    <circle
                      cx="18"
                      cy="18"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--border-strong)"
                      strokeWidth="2"
                      strokeDasharray="2 3"
                    />
                    {goalProgress > 0 && (
                      <motion.circle
                        cx="18"
                        cy="18"
                        r={ringRadius}
                        fill="none"
                        stroke="var(--accent-terracotta)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        initial={{ strokeDashoffset: ringCircumference }}
                        animate={{ strokeDashoffset: ringOffset }}
                        transition={{ type: "spring", stiffness: 220, damping: 26 }}
                      />
                    )}
                  </svg>
                )}

                {stamped ? (
                  <span
                    className="animate-stamp flex h-8 w-8 items-center justify-center rounded-full bg-sage text-on-terracotta"
                    style={{ "--stamp-rot": `${rot}deg` } as CSSProperties}
                  >
                    <Check className="h-4 w-4" strokeWidth={2.6} />
                  </span>
                ) : partial ? (
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-terracotta/40 bg-terracotta-soft text-terracotta"
                    style={{ transform: `rotate(${rot}deg)` }}
                  >
                    <span className="h-2 w-2 rounded-full bg-terracotta" />
                  </span>
                ) : day.isToday ? (
                  <span className="h-2 w-2 rounded-full bg-terracotta/70" />
                ) : (
                  <span className="h-7 w-7 rounded-full border border-dashed border-border-strong/70 bg-surface/50" />
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-border/70 pt-2">
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              goalCompleted
                ? "bg-sage"
                : streak > 0
                ? "bg-terracotta"
                : "bg-border-strong"
            }`}
          />
          <span className="tabular-nums text-xs font-medium text-ink-muted">
            {streak > 0
              ? `${streak} ${streak === 1 ? "día seguido" : "días seguidos"}`
              : "Empieza tu lectura de hoy"}
          </span>
        </div>

        <span
          className={`tabular-nums text-xs font-semibold ${
            goalCompleted ? "text-sage" : "text-ink"
          }`}
        >
          {todayMinutes} / {dailyGoalMinutes} min
        </span>
      </div>
    </motion.button>
  );
}
