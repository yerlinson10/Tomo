import { Check, Download, ExternalLink, Play, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppMenuButton } from "../components/layout/AppMenu";
import { SelectField } from "../components/ui/SelectField";
import { api, events } from "../lib/ipc";
import {
  hasNativeAndroidTts,
  listVoices,
  openSystemTtsSettings,
  resolveOfflineVoice,
  sortVoices,
  speakText,
  stopSpeaking,
  toOfflineVoiceConfig,
} from "../lib/tts";
import type {
  DictionaryPackStatus,
  TtsVoiceDownloadEvent,
  TtsVoiceStatus,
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
  const [offlineVoices, setOfflineVoices] = useState<TtsVoiceStatus[]>([]);
  const [busyVoice, setBusyVoice] = useState<string | null>(null);
  const [voiceProgress, setVoiceProgress] = useState<TtsVoiceDownloadEvent | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const refreshPacks = useCallback(async () => {
    try {
      setPacks(await api.listDictionaryPacks());
    } catch {
      setPacks([]);
    }
  }, []);

  const refreshOfflineVoices = useCallback(async () => {
    try {
      setOfflineVoices(await api.listTtsVoices());
    } catch {
      setOfflineVoices([]);
    }
  }, []);

  useEffect(() => {
    void refreshPacks();
    void refreshOfflineVoices();
    const syncVoices = () => setVoices(listVoices());
    syncVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", syncVoices);
    let unlisten: (() => void) | null = null;
    void events
      .onTtsVoiceDownload((payload) => {
        setVoiceProgress(payload);
        if (payload.stage === "ready" || payload.stage === "error") {
          void refreshOfflineVoices();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
      unlisten?.();
    };
  }, [refreshOfflineVoices, refreshPacks]);

  const activeOfflineVoice = resolveOfflineVoice(
    offlineVoices,
    appSettings.ttsOfflineVoiceId
  );

  const formatDownloadLabel = (voiceId: string) => {
    if (!voiceProgress || voiceProgress.voiceId !== voiceId) {
      return "Descargando…";
    }
    if (voiceProgress.stage === "extracting") {
      return "Instalando…";
    }
    if (voiceProgress.totalBytes && voiceProgress.totalBytes > 0) {
      const pct = Math.min(
        100,
        Math.round((voiceProgress.bytesDownloaded / voiceProgress.totalBytes) * 100)
      );
      return `${pct}%`;
    }
    return "Descargando…";
  };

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
            <div className="mt-3 flex gap-2">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onUpdateReader({ theme: theme.id })}
                  className={`flex-1 rounded-xl border py-2 text-xs font-medium ${
                    readerSettings.theme === theme.id
                      ? "border-transparent bg-brand"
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

            <div className="mt-4">
              <p className="text-xs font-semibold text-fg">Voces sin conexión</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Descarga una voz para escuchar tus libros sin conexión a internet.
              </p>
              {ttsError && (
                <p className="mt-2 text-xs text-[var(--danger)]">{ttsError}</p>
              )}
              <div className="mt-2.5 space-y-2">
                {offlineVoices.map((voice) => {
                  const isActive = activeOfflineVoice?.id === voice.id;
                  const isDownloading = busyVoice === voice.id;
                  const pct =
                    isDownloading &&
                    voiceProgress?.voiceId === voice.id &&
                    voiceProgress.totalBytes &&
                    voiceProgress.totalBytes > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (voiceProgress.bytesDownloaded / voiceProgress.totalBytes) * 100
                          )
                        )
                      : null;

                  return (
                    <div
                      key={voice.id}
                      className={`rounded-xl border px-3 py-2.5 ${
                        isActive
                          ? "border-[var(--accent-soft-border)] bg-brand-soft"
                          : "border-line bg-surface"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-fg">
                            {voice.label}
                          </p>
                          <p className="text-[11px] text-muted">
                            {voice.quality} · ~{voice.sizeMb} MB
                            {isActive ? " · Activa" : ""}
                          </p>
                        </div>

                        {voice.installed ? (
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold">
                                <Check className="h-3 w-3" />
                                Activa
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateApp({
                                    ttsOfflineVoiceId: voice.id,
                                    ttsLang: voice.language,
                                  })
                                }
                                className="btn-soft rounded-full px-3 py-1.5 text-xs font-medium"
                              >
                                Usar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setTtsError(null);
                                void api
                                  .deleteTtsVoice(voice.id)
                                  .then(() => {
                                    if (appSettings.ttsOfflineVoiceId === voice.id) {
                                      onUpdateApp({ ttsOfflineVoiceId: "" });
                                    }
                                    return refreshOfflineVoices();
                                  })
                                  .catch((e) =>
                                    setTtsError(
                                      e instanceof Error ? e.message : String(e)
                                    )
                                  );
                              }}
                              className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-[var(--danger)]"
                              aria-label={`Eliminar ${voice.label}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyVoice !== null}
                            onClick={() => {
                              setBusyVoice(voice.id);
                              setVoiceProgress(null);
                              setTtsError(null);
                              void api
                                .downloadTtsVoice(voice.id)
                                .then((installed) => {
                                  if (!appSettings.ttsOfflineVoiceId) {
                                    onUpdateApp({
                                      ttsOfflineVoiceId: installed.id,
                                      ttsLang: installed.language,
                                    });
                                  }
                                  return refreshOfflineVoices();
                                })
                                .catch((e) =>
                                  setTtsError(
                                    e instanceof Error ? e.message : String(e)
                                  )
                                )
                                .finally(() => {
                                  setBusyVoice(null);
                                  setVoiceProgress(null);
                                });
                            }}
                            className="btn-soft flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {isDownloading ? formatDownloadLabel(voice.id) : "Descargar"}
                          </button>
                        )}
                      </div>

                      {pct !== null && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-app">
                          <div
                            className="h-full rounded-full bg-brand transition-all duration-150"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <SelectField
                label="Voz del dispositivo"
                value={appSettings.ttsVoiceUri}
                onChange={(ttsVoiceUri) => onUpdateApp({ ttsVoiceUri })}
                options={[
                  { value: "", label: "Predeterminada del sistema" },
                  ...sortVoices(voices, appSettings.ttsLang).map((voice) => ({
                    value: voice.voiceURI,
                    label: voice.name,
                    hint: voice.lang,
                  })),
                ]}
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

            <button
              type="button"
              onClick={() => {
                setTtsError(null);
                stopSpeaking();
                speakText("Hola, así suena Tomo al leer en voz alta.", {
                  rate: appSettings.ttsRate,
                  voiceUri: appSettings.ttsVoiceUri,
                  lang: appSettings.ttsLang,
                  offlineVoice: toOfflineVoiceConfig(activeOfflineVoice),
                  onError: (msg) => setTtsError(msg),
                });
              }}
              className="btn-soft mt-3 flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-sm font-semibold"
            >
              <Play className="h-4 w-4" />
              {activeOfflineVoice
                ? `Escuchar prueba (${activeOfflineVoice.label.split("·")[1]?.trim() || "Sin conexión"})`
                : "Escuchar prueba"}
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
