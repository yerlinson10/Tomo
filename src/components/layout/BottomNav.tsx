import { BookOpen, Compass } from "lucide-react";

export type AppTab = "library" | "explore";

interface BottomNavProps {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

export function BottomNav({ activeTab, onSelect }: BottomNavProps) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-elevated safe-bottom"
      aria-label="Navegación principal"
    >
      <div className="mx-auto flex h-16 max-w-2xl items-center justify-around px-4">
        <button
          type="button"
          onClick={() => onSelect("library")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition-colors ${
            activeTab === "library" ? "text-fg" : "text-muted"
          }`}
        >
          <span
            className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
              activeTab === "library" ? "bg-surface" : "bg-transparent"
            }`}
          >
            <BookOpen
              className="h-4 w-4"
              strokeWidth={activeTab === "library" ? 2.3 : 1.7}
            />
          </span>
          <span>Biblioteca</span>
        </button>

        <button
          type="button"
          onClick={() => onSelect("explore")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition-colors ${
            activeTab === "explore" ? "text-fg" : "text-muted"
          }`}
        >
          <span
            className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
              activeTab === "explore" ? "bg-surface" : "bg-transparent"
            }`}
          >
            <Compass
              className="h-4 w-4"
              strokeWidth={activeTab === "explore" ? 2.3 : 1.7}
            />
          </span>
          <span>Explorar</span>
        </button>
      </div>
    </nav>
  );
}
