import { Download, ExternalLink, Play, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppMenuButton } from "../components/layout/AppMenu";
import { SelectField } from "../components/ui/SelectField";
import { api } from "../lib/ipc";
import {
  buildOfflineVoiceSelectOptions,
  buildOnlineVoiceSelectOptions,
  getOfflineVoiceSelectValue,
  getOnlineVoiceSelectValue,
  hasNativeAndroidTts,
  listVoices,
  openSystemTtsSettings,
  parseOfflineVoiceSelectChange,
  parseOnlineVoiceSelectChange,
  speakText,
  stopSpeaking,
} from "../lib/tts";
import type {
  DictionaryPackStatus,
  OnlineTtsVoice,
} from "../types/book";
import type { AppSettings, ReaderSettings, ReaderTheme } from "../types/settings";
import type { UpdateUiStatus } from "../types/update";

interface SettingsPageProps {
  theme?: ReaderTheme;
  readerSettings: ReaderSettings;
  appSettings: AppSettings;
  onUpdateReader: (patch: Partial<ReaderSettings>) => void;
  onUpdateApp: (patch: Partial<AppSettings>) => void;
  onOpenMenu: () => void;
  currentVersion?: string;
  updateStatus?: UpdateUiStatus;
  updateError?: string | null;
  availableVersion?: string | null;
  onCheckUpdate?: () => void;
  onInstallUpdate?: () => void;
}

const THEMES: Array<{ id: ReaderTheme; label: string }> = [
  { id: "light", label: "Papel" },
  { id: "sepia", label: "Sepia" },
  { id: "oled", label: "OLED" },
  { id: "eink", label: "Tinta" },
];

export function SettingsPage({
  readerSettings,
  appSettings,
  onUpdateReader,
  onUpdateApp,
  onOpenMenu,
  currentVersion,
  updateStatus = "idle",
  updateError,
  availableVersion,
  onCheckUpdate,
  onInstallUpdate,
}: SettingsPageProps) {
  const [packs, setPacks] = useState<DictionaryPackStatus[]>([]);
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [dictError, setDictError] = useState<string | null>(null);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [onlineVoices, setOnlineVoices] = useState<OnlineTtsVoice[]>([]);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const refreshPacks = useCallback(async () => {
    try {
      setPacks(await api.listDictionaryPacks());
    } catch {
      setPacks([]);
    }
  }, []);

  const refreshOnlineVoices = useCallback(async () => {
    try {
      setOnlineVoices(await api.listOnlineTtsVoices());
    } catch {
      setOnlineVoices([]);
    }
  }, []);

  useEffect(() => {
    void refreshPacks();
    void refreshOnlineVoices();
    const syncVoices = () => setVoices(listVoices());
    syncVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", syncVoices);
    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
    };
  }, [refreshOnlineVoices, refreshPacks]);

  return (
    <div className="animate-view-enter flex h-full flex-col bg-app text-fg">
      <header className="safe-top border-b border-line bg-app px-4 pb-3 pt-3">
        <div className="mx-auto flex max-w-2xl items-center gap-1">
          <AppMenuButton onOpen={onOpenMenu} />
          <h1 className="font-editorial text-[28px] font-semibold tracking-tight text-fg">Ajustes</h1>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 pb-24">
        <div className="mx-auto max-w-2xl space-y-4 py-4">
          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Apariencia</h2>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onUpdateReader({ theme: theme.id })}
                  className={`rounded-xl border py-2 text-xs font-medium ${
                    readerSettings.theme === theme.id
                      ? "border-transparent bg-brand"
                      : "border-line bg-surface text-fg"
                  }`}
                >
                  {theme.label}
                </button>
              ))}
            </div>
            {readerSettings.theme === "eink" && (
              <p className="mt-2.5 text-xs leading-relaxed text-muted">
                Modo Tinta activo: escala de grises mate tipo Kindle, bordes nítidos y refresco escalonado sin deslizamientos.
              </p>
            )}
          </section>

          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Lectura en voz alta</h2>
            <label className="mt-3 block space-y-1">
              <span className="text-xs text-muted">
                Velocidad {appSettings.ttsRate.toFixed(1)}x
              </span>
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

            <p className="mt-3 text-xs leading-relaxed text-muted">
              Con internet usa voces neuronales de alta calidad; sin conexión usa la voz de tu dispositivo o el audio guardado de cada capítulo.
            </p>
            {ttsError && (
              <p className="mt-2 text-xs text-[var(--danger)]">{ttsError}</p>
            )}

            <div className="mt-3.5 space-y-3">
              <SelectField
                label="Voz con internet"
                value={getOnlineVoiceSelectValue(
                  appSettings.ttsOnlineVoiceId,
                  onlineVoices,
                  []
                )}
                onChange={(val) =>
                  onUpdateApp(parseOnlineVoiceSelectChange(val, onlineVoices, []))
                }
                options={buildOnlineVoiceSelectOptions(
                  onlineVoices,
                  [],
                  voices,
                  appSettings.ttsLang
                )}
              />
              <SelectField
                label="Voz sin internet"
                value={getOfflineVoiceSelectValue(null, appSettings.ttsVoiceUri)}
                onChange={(val) =>
                  onUpdateApp(parseOfflineVoiceSelectChange(val, []))
                }
                options={buildOfflineVoiceSelectOptions(
                  [],
                  voices,
                  appSettings.ttsLang
                )}
              />
            </div>

            {hasNativeAndroidTts() && (
              <button
                type="button"
                onClick={() => openSystemTtsSettings()}
                className="btn-soft mt-2.5 flex w-full items-center justify-center gap-2 rounded-2xl py-2 text-xs font-medium"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Gestionar voces de Android
              </button>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTtsError(null);
                  stopSpeaking();
                  speakText("Hola, así suena tu voz con internet en Tomo.", {
                    rate: appSettings.ttsRate,
                    voiceUri: appSettings.ttsVoiceUri,
                    lang: appSettings.ttsLang,
                    onlineVoiceSelection: appSettings.ttsOnlineVoiceId,
                    offlineVoice: null,
                    installedOfflineVoices: [],
                    onError: (msg) => setTtsError(msg),
                  });
                }}
                className="btn-soft flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold"
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Probar con internet</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTtsError(null);
                  stopSpeaking();
                  speakText("Hola, así suena tu voz sin internet en Tomo.", {
                    rate: appSettings.ttsRate,
                    voiceUri: appSettings.ttsVoiceUri,
                    lang: appSettings.ttsLang,
                    onlineVoiceSelection: `system:${appSettings.ttsVoiceUri || ""}`,
                    offlineVoice: null,
                    installedOfflineVoices: [],
                    onError: (msg) => setTtsError(msg),
                  });
                }}
                className="btn-soft flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold"
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Probar sin internet</span>
              </button>
            </div>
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
            {dictError && (
              <p className="mt-2 text-xs text-[var(--danger)]">{dictError}</p>
            )}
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
                        setDictError(null);
                        void api
                          .downloadDictionaryPack(pack.id)
                          .then(refreshPacks)
                          .catch((e) =>
                            setDictError(e instanceof Error ? e.message : String(e))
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

          <section className="card-tactile rounded-2xl p-4">
            <h2 className="text-sm font-semibold text-fg">Actualizaciones</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Versión instalada: {currentVersion || "—"}. Tomo busca versiones nuevas al abrir
              la app y conserva tu biblioteca.
            </p>
            <p className="mt-2 text-xs text-muted">
              {updateStatus === "checking"
                ? "Buscando actualización…"
                : updateStatus === "downloading"
                ? "Descargando la nueva versión…"
                : updateStatus === "ready"
                ? `Tomo ${availableVersion ?? ""} está lista para instalar`
                : updateStatus === "upToDate"
                ? "Tomo está al día"
                : updateStatus === "error"
                ? updateError || "No se pudo comprobar la actualización"
                : "Puedes buscar una versión nueva cuando quieras."}
            </p>
            {updateError && updateStatus !== "error" && (
              <p className="mt-2 text-xs text-[var(--danger)]">{updateError}</p>
            )}
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onCheckUpdate?.()}
                disabled={updateStatus === "checking" || updateStatus === "downloading"}
                className="btn-soft min-h-11 rounded-2xl py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                Buscar ahora
              </button>
              {updateStatus === "ready" && (
                <button
                  type="button"
                  onClick={() => onInstallUpdate?.()}
                  className="btn-primary min-h-11 rounded-2xl py-2.5 text-sm font-semibold"
                >
                  Instalar {availableVersion ? `Tomo ${availableVersion}` : "actualización"}
                </button>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
