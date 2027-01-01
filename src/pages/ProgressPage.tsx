import { motion } from "framer-motion";
import { Award, BookOpen, Check, Clock, Flame, Sparkles, Target } from "lucide-react";
import { AppMenuButton } from "../components/layout/AppMenu";
import { GoalRing } from "../components/progress/GoalRing";
import type { useReadingStats } from "../hooks/useReadingStats";

type StatsSummary = ReturnType<typeof useReadingStats>["summary"];

interface ProgressPageProps {
  summary: StatsSummary;
  booksCount: number;
  finishedBooksCount: number;
  onChangeGoal: (minutes: number) => void;
  onStartReading: () => void;
  onOpenMenu: () => void;
}

const GOAL_PRESETS = [10, 15, 30, 45, 60];

export function ProgressPage({
  summary,
  booksCount,
  finishedBooksCount,
  onChangeGoal,
  onStartReading,
  onOpenMenu,
}: ProgressPageProps) {
  const milestones = [
    {
      id: "first-page",
      title: "Primera página",
      desc: "Lee tu primera página en Tomo",
      unlocked: summary.totalPagesEver >= 1,
    },
    {
      id: "daily-goal",
      title: "Meta cumplida",
      desc: `Completa ${summary.dailyGoalMinutes} min en un día`,
      unlocked: summary.goalCompleted,
    },
    {
      id: "streak-3",
      title: "Hábito en marcha",
      desc: "Mantén una racha de 3 días seguidos",
      unlocked: summary.streak >= 3,
    },
    {
      id: "pages-100",
      title: "Lector constante",
      desc: "Acumula 100 páginas leídas",
      unlocked: summary.totalPagesEver >= 100,
    },
  ];

  const remaining = Math.max(0, summary.dailyGoalMinutes - summary.todayMinutes);

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line bg-app/95 px-4 pb-3 pt-4 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex min-w-0 items-center gap-1">
            <AppMenuButton onOpen={onOpenMenu} />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-fg">
                Tu progreso
              </h1>
              <p className="text-[11px] text-muted">
                Construye tu hábito de lectura día a día
              </p>
            </div>
          </div>
          <div className="bg-streak-soft flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold">
            <Flame className="h-4 w-4" />
            <span className="tabular-nums">
              {summary.streak} {summary.streak === 1 ? "día" : "días"}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl space-y-4 py-4">
          {/* Daily Goal Hero Card */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="card-tactile flex items-center gap-5 rounded-3xl p-5"
          >
            <GoalRing
              progress={summary.goalProgress}
              size={108}
              strokeWidth={9}
              label={`${summary.todayMinutes}m`}
              sublabel={`de ${summary.dailyGoalMinutes} min`}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-streak" />
                <span className="text-xs font-bold text-fg">
                  {summary.goalCompleted
                    ? "¡Meta de hoy completada!"
                    : remaining === summary.dailyGoalMinutes
                    ? "Empieza tu lectura hoy"
                    : `Te faltan ${remaining} min hoy`}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {summary.todayPages > 0
                  ? `Llevas ${summary.todayPages} ${
                      summary.todayPages === 1 ? "página" : "páginas"
                    } hoy. Cada página cuenta para tu racha.`
                  : "Unos minutos al día bastan para mantener viva tu racha de lectura."}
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

          {/* Weekly Activity Strip */}
          <section className="card-tactile rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted">
                Esta semana
              </h2>
              <span className="tabular-nums text-[11px] font-medium text-brand">
                {summary.weekDays.filter((d) => d.active).length} / 7 días activos
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {summary.weekDays.map((day) => (
                <div
                  key={day.key}
                  className="flex flex-col items-center gap-1.5"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full border text-xs font-bold transition-all ${
                      day.metGoal
                        ? "border-transparent bg-[var(--streak)] text-white"
                        : day.active
                        ? "border-transparent bg-brand text-[var(--brand-fg)]"
                        : day.isToday
                        ? "border-2 border-[var(--brand)] bg-surface text-fg"
                        : "border-line bg-surface text-muted"
                    }`}
                  >
                    {day.metGoal || day.active ? (
                      <Check className="h-4 w-4" strokeWidth={2.5} />
                    ) : (
                      day.label
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-semibold ${
                      day.isToday ? "text-brand" : "text-muted"
                    }`}
                  >
                    {day.label}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="card-tactile rounded-2xl p-3.5">
              <Clock className="h-4 w-4 text-brand" />
              <p className="tabular-nums mt-2 text-lg font-bold text-fg">
                {summary.totalMinutesEver}m
              </p>
              <p className="text-[11px] text-muted">Tiempo total</p>
            </div>
            <div className="card-tactile rounded-2xl p-3.5">
              <BookOpen className="h-4 w-4 text-brand" />
              <p className="tabular-nums mt-2 text-lg font-bold text-fg">
                {summary.totalPagesEver}
              </p>
              <p className="text-[11px] text-muted">Páginas leídas</p>
            </div>
            <div className="card-tactile rounded-2xl p-3.5">
              <Award className="h-4 w-4 text-streak" />
              <p className="tabular-nums mt-2 text-lg font-bold text-fg">
                {finishedBooksCount}/{booksCount}
              </p>
              <p className="text-[11px] text-muted">Terminados</p>
            </div>
          </div>

          {/* Daily Goal Picker */}
          <section className="card-tactile rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <Target className="h-4 w-4 text-brand" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted">
                Meta diaria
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
                    className={`rounded-xl border py-2 text-xs font-semibold transition-all active:scale-95 ${
                      active
                        ? "border-transparent bg-brand"
                        : "border-line bg-surface text-fg"
                    }`}
                  >
                    {mins}m
                  </button>
                );
              })}
            </div>
          </section>

          {/* Milestones / Badges */}
          <section className="space-y-2">
            <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">
              Logros
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  className={`card-tactile rounded-2xl p-3.5 transition-opacity ${
                    m.unlocked ? "opacity-100" : "opacity-55"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full ${
                        m.unlocked
                          ? "bg-streak-soft text-streak"
                          : "bg-surface text-muted"
                      }`}
                    >
                      <Award className="h-3.5 w-3.5" />
                    </span>
                    {m.unlocked && (
                      <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[9px] font-bold">
                        Logrado
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs font-bold text-fg">{m.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">
                    {m.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
