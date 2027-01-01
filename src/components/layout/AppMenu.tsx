import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Compass, Flame, Menu, Settings, X } from "lucide-react";
import { useAndroidBack } from "../../hooks/useAndroidBack";
import type { AppTab } from "./BottomNav";

interface AppMenuButtonProps {
  onOpen: () => void;
}

export function AppMenuButton({ onOpen }: AppMenuButtonProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="btn-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg active:scale-95"
      aria-label="Abrir menú"
    >
      <Menu className="h-5 w-5" />
    </button>
  );
}

interface AppMenuProps {
  open: boolean;
  activeTab: AppTab;
  streak: number;
  onClose: () => void;
  onSelect: (tab: AppTab) => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof BookOpen }> = [
  { id: "library", label: "Biblioteca", icon: BookOpen },
  { id: "explore", label: "Explorar", icon: Compass },
  { id: "progress", label: "Progreso", icon: Flame },
  { id: "settings", label: "Ajustes", icon: Settings },
];

export function AppMenu({ open, activeTab, streak, onClose, onSelect }: AppMenuProps) {
  useAndroidBack(
    () => {
      onClose();
      return true;
    },
    open,
    40
  );

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.button
            type="button"
            aria-label="Cerrar menú"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/35"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className="safe-top safe-bottom absolute inset-y-0 left-0 flex w-[min(84vw,320px)] flex-col bg-elevated px-4 pt-4 shadow-[var(--card-shadow)]"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-lg font-bold tracking-tight text-fg">Tomo</p>
                <p className="text-[11px] text-muted">Tu biblioteca, siempre a mano</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-muted"
                aria-label="Cerrar menú"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="space-y-1.5" aria-label="Secciones">
              {ITEMS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSelect(id);
                      onClose();
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm font-semibold transition-transform active:scale-[0.99] ${
                      active ? "bg-brand-soft text-brand" : "text-fg"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="flex-1">{label}</span>
                    {id === "progress" && streak > 0 && (
                      <span className="tabular-nums rounded-full bg-[var(--streak)] px-1.5 text-[10px] font-bold text-white">
                        {streak}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
