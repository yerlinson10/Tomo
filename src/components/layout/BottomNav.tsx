import { BookOpen, Compass } from "lucide-react";

export type AppTab = "library" | "explore";

interface BottomNavProps {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

export function BottomNav({ activeTab, onSelect }: BottomNavProps) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-elevated/95 backdrop-blur-md safe-bottom"
      aria-label="Navegación principal"
    >
      <div className="mx-auto flex h-16 max-w-2xl items-center justify-around px-6">
        <button
          type="button"
          onClick={() => onSelect("library")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-95 ${
            activeTab === "library" ? "text-brand" : "text-muted"
          }`}
        >
          <span
            className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
              activeTab === "library" ? "bg-brand-soft" : "bg-transparent"
            }`}
          >
            <BookOpen
              className="h-4 w-4"
              strokeWidth={activeTab === "library" ? 2.3 : 1.75}
            />
          </span>
          <span>Biblioteca</span>
        </button>

        <button
          type="button"
          onClick={() => onSelect("explore")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-semibold transition-all duration-150 active:scale-95 ${
            activeTab === "explore" ? "text-brand" : "text-muted"
          }`}
        >
          <span
            className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
              activeTab === "explore" ? "bg-brand-soft" : "bg-transparent"
            }`}
          >
            <Compass
              className="h-4 w-4"
              strokeWidth={activeTab === "explore" ? 2.3 : 1.75}
            />
          </span>
          <span>Explorar</span>
        </button>
      </div>
    </nav>
  );
}
