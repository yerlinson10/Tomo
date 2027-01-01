import type {
  ReaderFontFamily,
  ReaderSettings,
  ReaderTheme,
} from "../../types/settings";
import { BottomSheet } from "../layout/BottomSheet";

interface AppearanceSheetProps {
  open: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
}

const THEMES: Array<{ id: ReaderTheme; label: string }> = [
  { id: "light", label: "Papel" },
  { id: "sepia", label: "Sepia" },
  { id: "oled", label: "OLED" },
];

const FONTS: Array<{ id: ReaderFontFamily; label: string }> = [
  { id: "serif", label: "Serif" },
  { id: "sans", label: "Sans" },
  { id: "mono", label: "Mono" },
];

export function AppearanceSheet({
  open,
  onClose,
  settings,
  onChange,
}: AppearanceSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Apariencia">
      <div className="space-y-5 pb-3">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">Tema</p>
          <div className="grid grid-cols-3 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange({ theme: t.id })}
                className={`rounded-lg border py-2.5 text-xs font-medium ${
                  settings.theme === t.id
                    ? "bg-accent border-transparent"
                    : "border-line bg-surface text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">Tipografía</p>
          <div className="grid grid-cols-3 gap-2">
            {FONTS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onChange({ fontFamily: f.id })}
                className={`rounded-lg border py-2.5 text-xs font-medium ${
                  settings.fontFamily === f.id
                    ? "bg-accent border-transparent"
                    : "border-line bg-surface text-fg"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">Tamaño de fuente</span>
            <span className="font-medium">{settings.fontSizePx} px</span>
          </div>
          <input
            type="range"
            min={14}
            max={28}
            step={1}
            value={settings.fontSizePx}
            onChange={(e) => onChange({ fontSizePx: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">Interlineado</span>
            <span className="font-medium">{settings.lineHeight.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={1.3}
            max={2.0}
            step={0.1}
            value={settings.lineHeight}
            onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">Márgenes laterales</span>
            <span className="font-medium">{settings.marginHorizontalPx} px</span>
          </div>
          <input
            type="range"
            min={14}
            max={38}
            step={2}
            value={settings.marginHorizontalPx}
            onChange={(e) =>
              onChange({ marginHorizontalPx: Number(e.target.value) })
            }
            className="w-full accent-[var(--accent)]"
          />
        </div>
      </div>
    </BottomSheet>
  );
}
