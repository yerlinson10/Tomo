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

const THEMES: Array<{
  id: ReaderTheme;
  label: string;
  bg: string;
  fg: string;
}> = [
  { id: "light", label: "Papel", bg: "#f6f3ec", fg: "#181c1a" },
  { id: "sepia", label: "Sepia", bg: "#f2e7cf", fg: "#34291e" },
  { id: "oled", label: "OLED", bg: "#000000", fg: "#eff2f0" },
  { id: "eink", label: "Tinta", bg: "#EAE9E3", fg: "#141413" },
];

const FONTS: Array<{ id: ReaderFontFamily; label: string; sample: string }> = [
  { id: "serif", label: "Serif", sample: '"Source Serif 4", Georgia, serif' },
  { id: "sans", label: "Sans", sample: "system-ui, sans-serif" },
  { id: "mono", label: "Mono", sample: "ui-monospace, monospace" },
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
          <div className="grid grid-cols-4 gap-2">
            {THEMES.map((t) => {
              const active = settings.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChange({ theme: t.id })}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold ${
                    active ? "border-2 border-[var(--fg)]" : "border-line"
                  }`}
                  style={{ backgroundColor: t.bg, color: t.fg }}
                >
                  <span>{t.label}</span>
                </button>
              );
            })}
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
                style={{ fontFamily: f.sample }}
                className={`rounded-xl border py-2.5 text-xs font-medium ${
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

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">Tamaño de fuente</span>
            <span className="tabular-nums font-medium">{settings.fontSizePx} px</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onChange({ fontSizePx: Math.max(14, settings.fontSizePx - 1) })
              }
              className="flex h-9 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-xs font-semibold"
              aria-label="Reducir fuente"
            >
              A-
            </button>
            <input
              type="range"
              min={14}
              max={28}
              step={1}
              value={settings.fontSizePx}
              onChange={(e) => onChange({ fontSizePx: Number(e.target.value) })}
              className="tomo-range w-full"
            />
            <button
              type="button"
              onClick={() =>
                onChange({ fontSizePx: Math.min(28, settings.fontSizePx + 1) })
              }
              className="flex h-9 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-sm font-semibold"
              aria-label="Aumentar fuente"
            >
              A+
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">Interlineado</span>
            <span className="tabular-nums font-medium">
              {settings.lineHeight.toFixed(1)}
            </span>
          </div>
          <input
            type="range"
            min={1.3}
            max={2.0}
            step={0.1}
            value={settings.lineHeight}
            onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
            className="tomo-range w-full"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">Márgenes laterales</span>
            <span className="tabular-nums font-medium">
              {settings.marginHorizontalPx} px
            </span>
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
            className="tomo-range w-full"
          />
        </div>
      </div>
    </BottomSheet>
  );
}
