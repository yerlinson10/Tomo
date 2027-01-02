import { AnimatePresence, motion } from "framer-motion";
import { BookmarkCheck, BookOpen, Compass, Home, Menu, Settings, X } from "lucide-react";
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
      className="btn-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink active:scale-95"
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
  { id: "home", label: "Inicio", icon: Home },
  { id: "library", label: "Biblioteca", icon: BookOpen },
  { id: "explore", label: "Explorar", icon: Compass },
  { id: "progress", label: "Cuaderno", icon: BookmarkCheck },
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
            className="absolute inset-0 bg-ink/30"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className="eink-drawer-panel eink-ink-appear safe-bottom absolute inset-y-0 left-0 flex w-[min(84vw,310px)] flex-col border-r border-border bg-surface-raised px-4 shadow-[var(--shadow-pill)]"
            style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 1.25rem)" }}
          >
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-terracotta-soft">
                  <span
                    aria-hidden="true"
                    className="block h-6 w-6 bg-terracotta"
                    style={{
                      WebkitMaskImage: "url(/logo-mark.png)",
                      maskImage: "url(/logo-mark.png)",
                      WebkitMaskSize: "contain",
                      maskSize: "contain",
                      WebkitMaskRepeat: "no-repeat",
                      maskRepeat: "no-repeat",
                      WebkitMaskPosition: "center",
                      maskPosition: "center",
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-bold leading-tight tracking-tight text-ink">
                    Tomo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-icon flex h-10 w-10 items-center justify-center rounded-full text-ink-muted"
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
                    className={`flex w-full items-center gap-3 rounded-[var(--radius-control)] px-3.5 py-3 text-left text-sm font-semibold transition-transform active:scale-[0.98] ${
                      active ? "bg-terracotta-soft text-terracotta" : "text-ink hover:bg-surface"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="flex-1">{label}</span>
                    {id === "progress" && streak > 0 && (
                      <span className="tabular-nums rounded-full bg-sage px-2 py-0.5 text-[10px] font-bold text-on-terracotta">
                        {streak}d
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
