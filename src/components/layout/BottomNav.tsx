import { motion } from "framer-motion";
import { BookOpen, Compass, Flame } from "lucide-react";

export type AppTab = "library" | "explore" | "progress" | "settings";

interface BottomNavProps {
  activeTab: AppTab;
  streak: number;
  onSelect: (tab: AppTab) => void;
}

const TABS: Array<{ id: AppTab; label: string; icon: typeof BookOpen }> = [
  { id: "library", label: "Biblioteca", icon: BookOpen },
  { id: "explore", label: "Explorar", icon: Compass },
  { id: "progress", label: "Progreso", icon: Flame },
];

export function BottomNav({ activeTab, streak, onSelect }: BottomNavProps) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-elevated/95 backdrop-blur-md safe-bottom"
      aria-label="Navegación principal"
    >
      <div className="mx-auto flex h-16 max-w-2xl items-center justify-around px-3">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-semibold transition-colors ${
                active ? "text-brand" : "text-muted"
              }`}
            >
              <span className="relative flex h-7 w-14 items-center justify-center">
                {active && (
                  <motion.span
                    layoutId="tomo-nav-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-brand-soft"
                  />
                )}
                <Icon
                  className="relative z-10 h-4 w-4"
                  strokeWidth={active ? 2.3 : 1.75}
                />
                {id === "progress" && streak > 0 && (
                  <span className="tabular-nums absolute -right-0.5 -top-0.5 z-10 rounded-full bg-[var(--streak)] px-1 text-[9px] font-bold text-white">
                    {streak}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
