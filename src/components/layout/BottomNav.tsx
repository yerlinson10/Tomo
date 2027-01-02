import { motion } from "framer-motion";
import { BookmarkCheck, BookOpen, Compass, Home } from "lucide-react";
import { haptic } from "../../lib/haptics";

export type AppTab = "home" | "library" | "explore" | "progress" | "settings";

interface BottomNavProps {
  activeTab: AppTab;
  streak: number;
  onSelect: (tab: AppTab) => void;
}

const TABS: Array<{ id: AppTab; label: string; icon: typeof BookOpen }> = [
  { id: "home", label: "Inicio", icon: Home },
  { id: "library", label: "Biblioteca", icon: BookOpen },
  { id: "explore", label: "Explorar", icon: Compass },
  { id: "progress", label: "Cuaderno", icon: BookmarkCheck },
];

export function BottomNav({ activeTab, streak, onSelect }: BottomNavProps) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-canvas safe-bottom"
      aria-label="Navegación principal"
    >
      <div className="mx-auto flex h-14 max-w-2xl items-stretch">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                haptic("selection");
                onSelect(id);
              }}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 transition-colors active:opacity-75 ${
                active ? "text-brand" : "text-ink-subtle hover:text-ink-muted"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="tomo-tab-indicator"
                  transition={{ type: "spring", stiffness: 460, damping: 36 }}
                  className="absolute top-0 h-[2.5px] w-9 rounded-b-full bg-brand"
                />
              )}

              <motion.span
                animate={{ scale: active ? 1.06 : 1, y: active ? -0.5 : 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
                className="relative flex items-center justify-center"
              >
                <Icon
                  className="h-[20px] w-[20px]"
                  strokeWidth={active ? 2.2 : 1.75}
                />
                {id === "progress" && streak > 0 && (
                  <span
                    className={`tabular-nums absolute -right-2.5 -top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ${
                      active
                        ? "bg-brand text-brand-fg"
                        : "bg-surface-sunken text-ink-muted"
                    }`}
                  >
                    {streak}
                  </span>
                )}
              </motion.span>

              <span
                className={`text-[11px] leading-tight ${
                  active ? "font-semibold" : "font-medium"
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
