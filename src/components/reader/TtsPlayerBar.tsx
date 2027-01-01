import { Pause, Play, Settings2, SkipBack, SkipForward, X } from "lucide-react";

interface TtsPlayerBarProps {
  paused: boolean;
  label: string;
  onPrev: () => void;
  onNext: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onStop: () => void;
}

export function TtsPlayerBar({
  paused,
  label,
  onPrev,
  onNext,
  onTogglePause,
  onOpenSettings,
  onStop,
}: TtsPlayerBarProps) {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 px-3 pb-3 safe-bottom">
      <div className="mx-auto max-w-2xl rounded-[28px] border border-line bg-elevated/95 px-3 py-2.5 shadow-[var(--card-shadow)] backdrop-blur-md">
        <div className="mb-2 flex items-center gap-2 px-1">
          <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-muted">{label}</p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-fg"
            aria-label="Ajustes de voz"
          >
            <Settings2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onStop}
            className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-fg"
            aria-label="Detener lectura"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onPrev}
            className="btn-soft flex h-11 w-11 items-center justify-center rounded-full"
            aria-label="Párrafo anterior"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            className="btn-primary flex h-12 w-12 items-center justify-center rounded-full"
            aria-label={paused ? "Reanudar lectura" : "Pausar lectura"}
          >
            {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={onNext}
            className="btn-soft flex h-11 w-11 items-center justify-center rounded-full"
            aria-label="Párrafo siguiente"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
