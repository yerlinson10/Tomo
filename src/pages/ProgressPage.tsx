import { motion } from "framer-motion";
import { Award, BookmarkCheck, BookOpen, Target } from "lucide-react";
import { useEffect, useRef } from "react";
import { StampStrip } from "../components/home/StampStrip";
import { AppMenuButton } from "../components/layout/AppMenu";
import { GoalRing } from "../components/progress/GoalRing";
import { useScrollDirection } from "../hooks/useScrollDirection";
import type { useReadingStats } from "../hooks/useReadingStats";

type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface ProgressPageProps {
  summary: StatsSummary;
  booksCount: number;
  finishedBooksCount: number;
  reselectNonce?: number;
  onChangeGoal: (minutes: number) => void;
  onStartReading: () => void;
  onOpenMenu: () => void;
}

const GOAL_PRESETS = [10, 15, 30, 45, 60];

export function ProgressPage({
  summary,
  booksCount,
  finishedBooksCount,
  reselectNonce = 0,
  onChangeGoal,
  onStartReading,
  onOpenMenu,
}: ProgressPageProps) {
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const { scrolled } = useScrollDirection(mainScrollRef);

  useEffect(() => {
    if (reselectNonce > 0) {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [reselectNonce]);
  const milestones = [
    {
      id: "first-page",
      title: "Primera lectura",
      desc: "1 página leída",
      unlocked: summary.totalPagesEver >= 1,
    },
    {
      id: "daily-goal",
      title: "Sello del día",
      desc: `${summary.dailyGoalMinutes} min en un día`,
      unlocked: summary.goalCompleted,
    },
    {
      id: "streak-3",
      title: "Ritmo constante",
      desc: "3 días seguidos",
      unlocked: summary.streak >= 3,
    },
    {
      id: "pages-100",
      title: "Cien páginas",
      desc: "100 páginas acumuladas",
      unlocked: summary.totalPagesEver >= 100,
    },
  ];

  const remaining = Math.max(0, summary.dailyGoalMinutes - summary.todayMinutes);

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header
        className={`safe-top border-b bg-canvas px-4 pb-2 pt-3 transition-colors duration-200 ${
          scrolled ? "border-border" : "border-transparent"
        }`}
      >
        <div className="mx-auto flex h-10 max-w-2xl items-center justify-between">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <h1 className="text-[24px] font-bold leading-none tracking-tight text-ink">
              Cuaderno
            </h1>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1.5 text-xs font-semibold text-sage">
            <BookmarkCheck className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {summary.streak} {summary.streak === 1 ? "día" : "días"}
            </span>
          </div>
        </div>
      </header>

      <main
        ref={mainScrollRef}
        className="animate-view-enter flex-1 overflow-y-auto px-4 pb-28"
      >
        <div className="mx-auto max-w-2xl space-y-5 py-3">
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="card-tactile flex items-center gap-5 rounded-[var(--radius-sheet)] p-5"
          >
            <GoalRing
              progress={summary.goalProgress}
              size={104}
              strokeWidth={8}
              label={`${summary.todayMinutes}m`}
              sublabel={`de ${summary.dailyGoalMinutes} min`}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-base font-bold text-ink">
                {summary.goalCompleted
                  ? "Meta diaria completada"
                  : remaining === summary.dailyGoalMinutes
                  ? `Meta diaria: ${summary.dailyGoalMinutes} min`
                  : `Faltan ${remaining} min hoy`}
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">
                {summary.todayPages > 0
                  ? `${summary.todayPages} ${
                      summary.todayPages === 1 ? "página" : "páginas"
                    } hoy · ${summary.streak} ${
                      summary.streak === 1 ? "día seguido" : "días seguidos"
                    }`
                  : `Aún sin lectura hoy · Constancia actual: ${summary.streak} ${
                      summary.streak === 1 ? "día" : "días"
                    }`}
              </p>
              <button
                type="button"
                onClick={onStartReading}
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Leer ahora</span>
              </button>
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.05 }}
            className="space-y-2"
          >
            <h2 className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">
              Sellos de esta semana
            </h2>
            <StampStrip summary={summary} />
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.1 }}
            className="card-tactile grid grid-cols-3 divide-x divide-border rounded-[var(--radius-card)] py-3.5"
          >
            <div className="px-3.5">
              <p className="tabular-nums text-lg font-bold text-ink">
                {summary.totalMinutesEver}m
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">Tiempo total</p>
            </div>
            <div className="px-3.5">
              <p className="tabular-nums text-lg font-bold text-ink">
                {summary.totalPagesEver}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">Páginas</p>
            </div>
            <div className="px-3.5">
              <p className="tabular-nums text-lg font-bold text-ink">
                {finishedBooksCount}/{booksCount}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">Terminados</p>
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.14 }}
            className="card-tactile rounded-[var(--radius-card)] p-4"
          >
            <div className="mb-3 flex items-center gap-2">
              <Target className="h-4 w-4 text-terracotta" />
              <h2 className="text-xs font-semibold text-ink-muted">
                Meta diaria de lectura
              </h2>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {GOAL_PRESETS.map((mins) => {
                const active = summary.dailyGoalMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onChangeGoal(mins)}
                    className={`tabular-nums rounded-[var(--radius-control)] border py-2 text-xs font-semibold transition-all active:scale-95 ${
                      active
                        ? "border-transparent bg-terracotta text-on-terracotta"
                        : "border-border bg-surface text-ink"
                    }`}
                  >
                    {mins}m
                  </button>
                );
              })}
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.18 }}
            className="space-y-2"
          >
            <h2 className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">
              Sellos coleccionables
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  className={`card-tactile rounded-[var(--radius-card)] p-3.5 transition-opacity ${
                    m.unlocked ? "opacity-100" : "opacity-55"
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-full ${
                      m.unlocked
                        ? "bg-sage-soft text-sage"
                        : "bg-surface text-ink-subtle"
                    }`}
                  >
                    <Award className="h-4 w-4" />
                  </span>
                  <p className="mt-2.5 text-xs font-bold text-ink">{m.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                    {m.desc}
                  </p>
                </div>
              ))}
            </div>
          </motion.section>
        </div>
      </main>
    </div>
  );
}
