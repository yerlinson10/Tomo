import { BookOpen, Compass } from "lucide-react";

export type AppTab = "library" | "explore";

interface BottomNavProps {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

export function BottomNav({ activeTab, onSelect }: BottomNavProps) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-app safe-bottom"
      aria-label="Navegación principal"
    >
      <div className="mx-auto flex h-16 max-w-2xl items-stretch">
        <button
          type="button"
          onClick={() => onSelect("library")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors ${
            activeTab === "library" ? "text-fg" : "text-muted"
          }`}
        >
          <BookOpen className="h-5 w-5" strokeWidth={activeTab === "library" ? 2.2 : 1.7} />
          <span>Biblioteca</span>
        </button>
        <button
          type="button"
          onClick={() => onSelect("explore")}
          className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors ${
            activeTab === "explore" ? "text-fg" : "text-muted"
          }`}
        >
          <Compass className="h-5 w-5" strokeWidth={activeTab === "explore" ? 2.2 : 1.7} />
          <span>Explorar</span>
        </button>
      </div>
    </nav>
  );
}
