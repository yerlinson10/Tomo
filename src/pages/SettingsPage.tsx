import { Download, Play, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AppMenuButton } from "../components/layout/AppMenu";
import { SelectField } from "../components/ui/SelectField";
import { listVoices, sortVoices, speakText, stopSpeaking } from "../lib/tts";
import { api } from "../lib/ipc";
import type { DictionaryPackStatus } from "../types/book";
import type { AppSettings, ReaderSettings, ReaderTheme } from "../types/settings";

interface SettingsPageProps {
  theme?: ReaderTheme;
  readerSettings: ReaderSettings;
  appSettings: AppSettings;
  onUpdateReader: (patch: Partial<ReaderSettings>) => void;
  onUpdateApp: (patch: Partial<AppSettings>) => void;
  onOpenMenu: () => void;
}

const THEMES: Array<{ id: ReaderTheme; label: string }> = [
  { id: "light", label: "Papel" },
  { id: "sepia", label: "Sepia" },
  { id: "oled", label: "OLED" },
];

export function SettingsPage({
  readerSettings,
  appSettings,
  onUpdateReader,
  onUpdateApp,
  onOpenMenu,
}: SettingsPageProps) {
  const [packs, setPacks] = useState<DictionaryPackStatus[]>([]);
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const refreshPacks = async () => {
    try {
      setPacks(await api.listDictionaryPacks());
    } catch {
      setPacks([]);
    }
  };

  useEffect(() => {
    void refreshPacks();
    const syncVoices = () => setVoices(listVoices());
    syncVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", syncVoices);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
  }, []);

  return (
    <div className="animate-view-enter flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line bg-app/95 px-4 pb-3 pt-3 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center gap-1">
          <AppMenuButton onOpen={onOpenMenu} />
          <h1 className="text-[28px] font-bold tracking-tight text-fg">Ajustes</h1>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl space-y-4 py-4">
          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Apariencia</h2>
            <div className="mt-3 flex gap-2">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onUpdateReader({ theme: theme.id })}
                  className={`flex-1 rounded-xl border py-2 text-xs font-medium ${
                    readerSettings.theme === theme.id
                      ? "border-transparent bg-brand text-white"
                      : "border-line bg-surface text-fg"
                  }`}
                >
                  {theme.label}
                </button>
              ))}
            </div>
          </section>

          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Lectura en voz alta</h2>
            <label className="mt-3 block space-y-1">
              <span className="text-xs text-muted">Velocidad {appSettings.ttsRate.toFixed(1)}x</span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={appSettings.ttsRate}
                onChange={(e) => onUpdateApp({ ttsRate: Number(e.target.value) })}
                className="tomo-range w-full"
              />
            </label>
            <div className="mt-3">
              <SelectField
                label="Voz"
                value={appSettings.ttsVoiceUri}
                onChange={(ttsVoiceUri) => onUpdateApp({ ttsVoiceUri })}
                options={[
                  { value: "", label: "La más natural disponible" },
                  ...sortVoices(voices, appSettings.ttsLang).map((voice) => ({
                    value: voice.voiceURI,
                    label: voice.name,
                    hint: voice.lang,
                  })),
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                speakText("Hola, así suena Tomo al leer en voz alta.", {
                  rate: appSettings.ttsRate,
                  voiceUri: appSettings.ttsVoiceUri,
                  lang: appSettings.ttsLang,
                });
              }}
              className="btn-soft mt-3 flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-sm font-semibold"
            >
              <Play className="h-4 w-4" />
              Escuchar prueba
            </button>
          </section>

          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Diccionario</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Con internet, Tomo consulta Wikcionario. Descarga un paquete para buscar sin conexión.
              Los paquetes vienen de Wikcionario y se publican bajo CC BY-SA 4.0.
            </p>
            <div className="mt-3">
              <SelectField
                label="Idioma preferido"
                value={appSettings.dictionaryLanguage}
                onChange={(dictionaryLanguage) => onUpdateApp({ dictionaryLanguage })}
                options={[
                  { value: "es", label: "Español" },
                  { value: "en", label: "Inglés" },
                ]}
              />
            </div>
            {error && <p className="mt-2 text-xs text-[var(--danger)]">{error}</p>}
            <div className="mt-3 space-y-2">
              {packs.map((pack) => (
                <div
                  key={pack.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2.5"
                >
                  <div>
                    <p className="text-sm font-medium text-fg">{pack.label}</p>
                    <p className="text-[11px] text-muted">
                      {pack.installed
                        ? `${pack.entryCount.toLocaleString("es")} entradas`
                        : "No descargado"}
                    </p>
                  </div>
                  {pack.installed ? (
                    <button
                      type="button"
                      onClick={() => {
                        void api.deleteDictionaryPack(pack.id).then(refreshPacks);
                      }}
                      className="btn-icon flex h-9 w-9 items-center justify-center rounded-full text-[var(--danger)]"
                      aria-label={`Eliminar ${pack.label}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyPack !== null}
                      onClick={() => {
                        setBusyPack(pack.id);
                        setError(null);
                        void api
                          .downloadDictionaryPack(pack.id)
                          .then(refreshPacks)
                          .catch((e) =>
                            setError(e instanceof Error ? e.message : String(e))
                          )
                          .finally(() => setBusyPack(null));
                      }}
                      className="btn-soft flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {busyPack === pack.id ? "Descargando…" : "Descargar"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
