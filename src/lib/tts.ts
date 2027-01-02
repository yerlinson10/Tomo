import type { OnlineTtsVoice, TtsVoiceStatus } from "../types/book";
import { api } from "./ipc";
import { nodePointToOffset } from "./offsets";

export const SYSTEM_VOICE_SENTINEL = "__system__";

export interface OfflineVoiceConfig {
  id: string;
  engine: "kokoro" | "piper";
  modelPath: string;
  tokensPath: string;
  dataDir: string;
  voicesPath?: string;
  speakerId?: number;
  kokoroLang?: string;
}

export interface SpeakOptions {
  rate?: number;
  voiceUri?: string;
  lang?: string;
  /** Online voice selector value: "online:<id>" | "offline:<id>" | "system:<uri>" */
  onlineVoiceSelection?: string;
  /** Resolved offline fallback voice (Kokoro-82M or Piper), or null for system voice */
  offlineVoice?: OfflineVoiceConfig | null;
  /** All installed offline voices so onlineVoiceSelection="offline:<id>" can resolve */
  installedOfflineVoices?: TtsVoiceStatus[];
  /** Optional upcoming paragraph text to pre-synthesize (strictly 1-slot low-RAM prefetch) */
  prefetchNextText?: string;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface TextParagraph {
  start: number;
  end: number;
  text: string;
}

export interface VoiceSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface AndroidTtsBridge {
  isAvailable(): boolean;
  speakPiper(
    requestId: number,
    modelPath: string,
    tokensPath: string,
    dataDir: string,
    text: string,
    speed: number
  ): void;
  speakKokoro?(
    requestId: number,
    modelPath: string,
    voicesPath: string,
    tokensPath: string,
    dataDir: string,
    lang: string,
    speakerId: number,
    text: string,
    speed: number
  ): void;
  speakSystem(requestId: number, text: string, lang: string, speed: number): void;
  stop(): void;
  openSystemTtsSettings(): void;
}

interface NativeTtsEvent {
  id: number;
  type: "end" | "error";
  message?: string;
}

declare global {
  interface Window {
    __TOMO_ANDROID_TTS__?: AndroidTtsBridge;
    __TOMO_TTS_EVENT__?: (event: NativeTtsEvent) => void;
  }
}

let speakGeneration = 0;
let nativeSpeaking = false;
let audioSpeaking = false;
let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;

// Strictly bounded 1-entry prefetch slot to eliminate inter-sentence/paragraph
// pauses while keeping RAM usage minimal.
let prefetchSlot: { key: string; promise: Promise<Blob> } | null = null;

let activeNativeCallbacks: {
  id: number;
  onEnd?: () => void;
  onError?: (message: string) => void;
} | null = null;

function cleanupAudio() {
  audioSpeaking = false;
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    try {
      activeAudio.pause();
      activeAudio.src = "";
    } catch {
      // Ignore teardown errors
    }
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
}

function clearPrefetch() {
  prefetchSlot = null;
}

function getAndroidBridge(): AndroidTtsBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.__TOMO_ANDROID_TTS__;
  if (!bridge) return null;
  try {
    return bridge.isAvailable() ? bridge : null;
  } catch {
    return bridge;
  }
}

function ensureNativeEventListener() {
  if (typeof window === "undefined") return;
  window.__TOMO_TTS_EVENT__ = (event: NativeTtsEvent) => {
    if (!event || !activeNativeCallbacks || event.id !== activeNativeCallbacks.id) {
      return;
    }
    const cb = activeNativeCallbacks;
    activeNativeCallbacks = null;
    nativeSpeaking = false;
    if (event.type === "error") {
      cb.onError?.(event.message || "Error al reproducir voz");
    } else {
      cb.onEnd?.();
    }
  };
}

export function hasNativeAndroidTts(): boolean {
  return getAndroidBridge() !== null;
}

export function openSystemTtsSettings(): void {
  getAndroidBridge()?.openSystemTtsSettings();
}

/**
 * Cleans literary book text before TTS synthesis so engines don't spell out
 * ALL-CAPS titles, stumble on soft hyphens, or read footnote brackets aloud.
 */
export function normalizeTextForTts(raw: string): string {
  let text = raw
    // Remove invisible soft hyphens and join words split across line breaks
    .replace(/\u00AD/g, "")
    .replace(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ])-\s+([a-záéíóúüñ])/g, "$1$2")
    // Strip numeric footnote markers like [1], [23]
    .replace(/\[\d+\]/g, "")
    // Normalize guillemets and dialogue dashes into natural pauses
    .replace(/[«»]/g, '"')
    .replace(/\s*[—–]\s*/g, ", ")
    // Collapse whitespace
    .replace(/\s+/g, " ")
    .trim();

  // Convert ALL-CAPS words of 4+ letters (e.g. "CAPÍTULO", "MISERABLES") to
  // lowercase/title form so espeak-ng doesn't spell them out letter by letter.
  text = text.replace(/\b[A-ZÁÉÍÓÚÜÑ]{4,}\b/g, (word) => {
    // Keep common Roman numerals intact (VIII, XIII, etc.)
    if (/^[IVXLCDM]+$/.test(word)) return word;
    return word[0] + word.slice(1).toLowerCase();
  });

  return text.replace(/\s+/g, " ").trim();
}

/**
 * Splits a normalized paragraph into natural sentence-sized chunks (<= maxLen)
 * so the first chunk begins speaking quickly and peak memory stays low.
 */
export function splitIntoSpeechChunks(text: string, maxLen = 220): string[] {
  const clean = normalizeTextForTts(text);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  const pushOversized = (part: string) => {
    if (part.length <= maxLen) {
      chunks.push(part);
      return;
    }
    const clauses = part.split(/(?<=[,;:])\s+/);
    let acc = "";
    for (const clause of clauses) {
      if (!acc) {
        acc = clause;
      } else if (acc.length + 1 + clause.length <= maxLen) {
        acc = `${acc} ${clause}`;
      } else {
        chunks.push(acc);
        acc = clause;
      }
    }
    if (acc) chunks.push(acc);
  };

  for (const sentence of sentences) {
    if (!current) {
      if (sentence.length > maxLen) {
        pushOversized(sentence);
      } else {
        current = sentence;
      }
    } else if (current.length + 1 + sentence.length <= maxLen) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      if (sentence.length > maxLen) {
        current = "";
        pushOversized(sentence);
      } else {
        current = sentence;
      }
    }
  }
  if (current) chunks.push(current);

  return chunks;
}

export function resolveOfflineVoice(
  voices: TtsVoiceStatus[],
  preferredId: string
): TtsVoiceStatus | null {
  if (preferredId === SYSTEM_VOICE_SENTINEL) {
    return null;
  }
  const installed = voices.filter(
    (v) => v.installed && v.modelPath && v.tokensPath && v.dataDir
  );
  if (preferredId) {
    const exact = installed.find((v) => v.id === preferredId);
    if (exact) return exact;
  }
  return installed[0] ?? null;
}

export function toOfflineVoiceConfig(voice: TtsVoiceStatus | null): OfflineVoiceConfig | null {
  if (!voice || !voice.installed || !voice.modelPath || !voice.tokensPath || !voice.dataDir) {
    return null;
  }
  const isKokoro = voice.engine === "kokoro" && Boolean(voice.voicesPath);
  return {
    id: voice.id,
    engine: isKokoro ? "kokoro" : "piper",
    modelPath: voice.modelPath,
    tokensPath: voice.tokensPath,
    dataDir: voice.dataDir,
    voicesPath: voice.voicesPath ?? undefined,
    speakerId: voice.speakerId ?? undefined,
    kokoroLang: voice.kokoroLang ?? undefined,
  };
}

export function listVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  return window.speechSynthesis.getVoices();
}

function voiceScore(voice: SpeechSynthesisVoice, lang: string): number {
  const wanted = lang.slice(0, 2).toLowerCase();
  const voiceLang = voice.lang.toLowerCase();
  const name = voice.name.toLowerCase();
  let score = 0;
  if (voiceLang.startsWith(wanted)) score += 60;
  if (voiceLang === lang.toLowerCase()) score += 10;
  if (name.includes("natural") || name.includes("neural") || name.includes("online")) score += 45;
  if (name.includes("google")) score += 28;
  if (name.includes("premium") || name.includes("enhanced")) score += 18;
  if (!voice.localService) score += 8;
  if (name.includes("helena") || name.includes("pablo") || name.includes("zira") || name.includes("david")) {
    score -= 20;
  }
  return score;
}

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: string,
  preferredUri?: string
): SpeechSynthesisVoice | null {
  if (preferredUri) {
    const preferred = voices.find((voice) => voice.voiceURI === preferredUri);
    if (preferred) return preferred;
  }
  if (voices.length === 0) return null;
  return [...voices].sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang))[0] ?? null;
}

export function sortVoices(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice[] {
  return [...voices].sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang));
}

export function buildOfflineVoiceSelectOptions(
  offlineVoices: TtsVoiceStatus[],
  systemVoices: SpeechSynthesisVoice[],
  lang: string
): VoiceSelectOption[] {
  const installedOffline = offlineVoices.filter((v) => v.installed);
  const offlineOptions: VoiceSelectOption[] = installedOffline.map((voice) => ({
    value: `offline:${voice.id}`,
    label: voice.label,
    hint:
      voice.engine === "kokoro"
        ? "IA local · Kokoro-82M"
        : `IA local · Piper (${voice.quality})`,
  }));
  const systemOptions: VoiceSelectOption[] = [
    { value: "system:", label: "Predeterminada del sistema", hint: "Voz del dispositivo" },
    ...sortVoices(systemVoices, lang).map((voice) => ({
      value: `system:${voice.voiceURI}`,
      label: voice.name,
      hint: `Voz del dispositivo · ${voice.lang}`,
    })),
  ];
  return [...offlineOptions, ...systemOptions];
}

export function buildOnlineVoiceSelectOptions(
  onlineVoices: OnlineTtsVoice[],
  offlineVoices: TtsVoiceStatus[],
  systemVoices: SpeechSynthesisVoice[],
  lang: string
): VoiceSelectOption[] {
  const onlineOptions: VoiceSelectOption[] = onlineVoices.map((voice) => ({
    value: `online:${voice.id}`,
    label: voice.label,
    hint: `IA en la nube · ${voice.gender}`,
  }));
  return [
    ...onlineOptions,
    ...buildOfflineVoiceSelectOptions(offlineVoices, systemVoices, lang),
  ];
}

export function getOfflineVoiceSelectValue(
  activeOfflineVoice: TtsVoiceStatus | null,
  ttsVoiceUri: string
): string {
  if (activeOfflineVoice) {
    return `offline:${activeOfflineVoice.id}`;
  }
  return `system:${ttsVoiceUri || ""}`;
}

export function getOnlineVoiceSelectValue(
  ttsOnlineVoiceId: string,
  onlineVoices: OnlineTtsVoice[],
  offlineVoices: TtsVoiceStatus[]
): string {
  if (ttsOnlineVoiceId.startsWith("online:")) {
    const id = ttsOnlineVoiceId.slice("online:".length);
    if (onlineVoices.length === 0 || onlineVoices.some((v) => v.id === id)) {
      return ttsOnlineVoiceId;
    }
  }
  if (ttsOnlineVoiceId.startsWith("offline:")) {
    const id = ttsOnlineVoiceId.slice("offline:".length);
    if (offlineVoices.some((v) => v.id === id && v.installed)) {
      return ttsOnlineVoiceId;
    }
  }
  if (ttsOnlineVoiceId.startsWith("system:")) {
    return ttsOnlineVoiceId;
  }
  return onlineVoices[0] ? `online:${onlineVoices[0].id}` : "system:";
}

export function parseOfflineVoiceSelectChange(
  value: string,
  offlineVoices: TtsVoiceStatus[]
): { ttsOfflineVoiceId: string; ttsVoiceUri?: string; ttsLang?: string } {
  if (value.startsWith("offline:")) {
    const id = value.slice("offline:".length);
    const found = offlineVoices.find((v) => v.id === id);
    return {
      ttsOfflineVoiceId: id,
      ...(found ? { ttsLang: found.language } : {}),
    };
  }
  const uri = value.startsWith("system:") ? value.slice("system:".length) : value;
  return {
    ttsOfflineVoiceId: SYSTEM_VOICE_SENTINEL,
    ttsVoiceUri: uri,
  };
}

export function parseOnlineVoiceSelectChange(
  value: string,
  onlineVoices: OnlineTtsVoice[],
  offlineVoices: TtsVoiceStatus[]
): { ttsOnlineVoiceId: string; ttsLang?: string } {
  if (value.startsWith("online:")) {
    const id = value.slice("online:".length);
    const found = onlineVoices.find((v) => v.id === id);
    return {
      ttsOnlineVoiceId: value,
      ...(found ? { ttsLang: found.language } : {}),
    };
  }
  if (value.startsWith("offline:")) {
    const id = value.slice("offline:".length);
    const found = offlineVoices.find((v) => v.id === id);
    return {
      ttsOnlineVoiceId: value,
      ...(found ? { ttsLang: found.language } : {}),
    };
  }
  return { ttsOnlineVoiceId: value };
}

export function getSelectedOnlineCloudVoiceId(
  ttsOnlineVoiceId: string,
  onlineVoices: OnlineTtsVoice[]
): string {
  if (ttsOnlineVoiceId.startsWith("online:")) {
    const id = ttsOnlineVoiceId.slice("online:".length);
    if (onlineVoices.length === 0 || onlineVoices.some((v) => v.id === id)) {
      return id;
    }
  }
  return onlineVoices[0]?.id ?? "es-MX-DaliaNeural";
}

export function isSpeaking(): boolean {
  if (nativeSpeaking || audioSpeaking) return true;
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  return window.speechSynthesis.speaking && !window.speechSynthesis.paused;
}

export function stopSpeaking() {
  speakGeneration += 1;
  activeNativeCallbacks = null;
  nativeSpeaking = false;
  cleanupAudio();
  clearPrefetch();
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      bridge.stop();
    } catch {
      // Ignore bridge shutdown edge cases
    }
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

type SynthesizedBackend =
  | { kind: "online"; voiceId: string }
  | { kind: "offline"; voice: OfflineVoiceConfig }
  | { kind: "system"; voiceUri?: string };

function resolvePrimaryAndFallback(options: SpeakOptions): {
  primary: SynthesizedBackend;
  fallback: SynthesizedBackend;
} {
  const fallback: SynthesizedBackend = options.offlineVoice
    ? { kind: "offline", voice: options.offlineVoice }
    : { kind: "system", voiceUri: options.voiceUri };

  const sel = options.onlineVoiceSelection || "";
  if (sel.startsWith("online:")) {
    const id = sel.slice("online:".length);
    if (id) {
      return { primary: { kind: "online", voiceId: id }, fallback };
    }
  }
  if (sel.startsWith("offline:")) {
    const id = sel.slice("offline:".length);
    const match =
      options.installedOfflineVoices?.find((v) => v.id === id && v.installed) ?? null;
    const cfg = toOfflineVoiceConfig(match);
    if (cfg) {
      return { primary: { kind: "offline", voice: cfg }, fallback };
    }
  }
  if (sel.startsWith("system:")) {
    const uri = sel.slice("system:".length);
    return { primary: { kind: "system", voiceUri: uri || options.voiceUri }, fallback };
  }
  return { primary: fallback, fallback };
}

function backendKey(backend: SynthesizedBackend, rate: number, text: string): string {
  const id =
    backend.kind === "online"
      ? `on:${backend.voiceId}`
      : backend.kind === "offline"
      ? `off:${backend.voice.id}`
      : `sys:${backend.voiceUri || ""}`;
  return `${id}|${rate.toFixed(2)}|${text}`;
}

async function synthesizeBlob(
  backend: Exclude<SynthesizedBackend, { kind: "system" }>,
  text: string,
  rate: number
): Promise<Blob> {
  if (backend.kind === "online") {
    const mp3 = await api.synthesizeOnlineTtsAudio(backend.voiceId, text, rate);
    return new Blob([mp3], { type: "audio/mpeg" });
  }
  const wav = await api.synthesizeTtsAudio(backend.voice.id, text, rate);
  return new Blob([wav], { type: "audio/wav" });
}

function getOrSynthesizeBlob(
  backend: Exclude<SynthesizedBackend, { kind: "system" }>,
  text: string,
  rate: number
): Promise<Blob> {
  const key = backendKey(backend, rate, text);
  if (prefetchSlot && prefetchSlot.key === key) {
    const hit = prefetchSlot.promise;
    prefetchSlot = null;
    return hit;
  }
  return synthesizeBlob(backend, text, rate);
}

function scheduleSinglePrefetch(
  backend: SynthesizedBackend,
  text: string | undefined,
  rate: number
) {
  if (!text || backend.kind === "system") return;
  const key = backendKey(backend, rate, text);
  if (prefetchSlot && prefetchSlot.key === key) return;
  // Replace any older slot so at most 1 chunk is ever buffered in RAM.
  const promise = synthesizeBlob(backend, text, rate);
  promise.catch(() => {
    if (prefetchSlot && prefetchSlot.key === key) {
      prefetchSlot = null;
    }
  });
  prefetchSlot = { key, promise };
}

function playBlob(blob: Blob, generation: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (generation !== speakGeneration) {
      resolve();
      return;
    }
    cleanupAudio();
    audioSpeaking = true;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudio = audio;
    activeAudioUrl = url;
    audio.onended = () => {
      if (generation !== speakGeneration) return;
      cleanupAudio();
      resolve();
    };
    audio.onerror = () => {
      if (generation !== speakGeneration) return;
      cleanupAudio();
      reject(new Error("No se pudo reproducir el audio sintetizado."));
    };
    audio.play().catch((err) => {
      if (generation !== speakGeneration) return;
      cleanupAudio();
      reject(err instanceof Error ? err : new Error("No se pudo reproducir el audio."));
    });
  });
}

function speakSystemChunk(
  text: string,
  lang: string,
  rate: number,
  voiceUri: string | undefined,
  generation: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (generation !== speakGeneration) {
      resolve();
      return;
    }
    const bridge = getAndroidBridge();
    if (bridge) {
      ensureNativeEventListener();
      activeNativeCallbacks = {
        id: generation,
        onEnd: () => resolve(),
        onError: (msg) => reject(new Error(msg)),
      };
      nativeSpeaking = true;
      try {
        bridge.speakSystem(generation, text, lang, rate);
      } catch (e) {
        activeNativeCallbacks = null;
        nativeSpeaking = false;
        reject(e instanceof Error ? e : new Error(String(e)));
      }
      return;
    }

    if (typeof window === "undefined" || !window.speechSynthesis) {
      reject(new Error("La síntesis de voz no está disponible en este dispositivo."));
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.pitch = 1;
    utterance.lang = lang;
    const voice = pickBestVoice(window.speechSynthesis.getVoices(), lang, voiceUri);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || lang;
    }
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

function speakAndroidOfflineChunk(
  bridge: AndroidTtsBridge,
  voice: OfflineVoiceConfig,
  text: string,
  rate: number,
  generation: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (generation !== speakGeneration) {
      resolve();
      return;
    }
    ensureNativeEventListener();
    activeNativeCallbacks = {
      id: generation,
      onEnd: () => resolve(),
      onError: (msg) => reject(new Error(msg)),
    };
    nativeSpeaking = true;
    try {
      if (voice.engine === "kokoro" && bridge.speakKokoro && voice.voicesPath) {
        bridge.speakKokoro(
          generation,
          voice.modelPath,
          voice.voicesPath,
          voice.tokensPath,
          voice.dataDir,
          voice.kokoroLang || "es",
          voice.speakerId ?? 28,
          text,
          rate
        );
      } else {
        bridge.speakPiper(
          generation,
          voice.modelPath,
          voice.tokensPath,
          voice.dataDir,
          text,
          rate
        );
      }
    } catch (e) {
      activeNativeCallbacks = null;
      nativeSpeaking = false;
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

export function speakText(text: string, options: SpeakOptions = {}) {
  const chunks = splitIntoSpeechChunks(text);
  if (chunks.length === 0) {
    options.onEnd?.();
    return;
  }

  const generation = ++speakGeneration;
  const lang = options.lang || "es-ES";
  const rate = options.rate ?? 1;
  const bridge = getAndroidBridge();

  cleanupAudio();
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }

  const { primary, fallback } = resolvePrimaryAndFallback(options);
  const nextParagraphFirstChunk = options.prefetchNextText
    ? splitIntoSpeechChunks(options.prefetchNextText)[0]
    : undefined;

  void (async () => {
    let activeBackend: SynthesizedBackend = primary;
    for (let i = 0; i < chunks.length; i++) {
      if (generation !== speakGeneration) return;
      const chunk = chunks[i];
      const upcomingChunk = chunks[i + 1] ?? nextParagraphFirstChunk;

      try {
        if (activeBackend.kind === "online") {
          audioSpeaking = true;
          let blob: Blob;
          try {
            blob = await getOrSynthesizeBlob(activeBackend, chunk, rate);
          } catch {
            // Network unavailable or online TTS error -> seamlessly fall back to offline voice
            if (generation !== speakGeneration) return;
            activeBackend = fallback;
            i -= 1;
            continue;
          }
          if (generation !== speakGeneration) return;
          scheduleSinglePrefetch(activeBackend, upcomingChunk, rate);
          await playBlob(blob, generation);
        } else if (activeBackend.kind === "offline") {
          if (bridge) {
            await speakAndroidOfflineChunk(bridge, activeBackend.voice, chunk, rate, generation);
          } else {
            audioSpeaking = true;
            const blob = await getOrSynthesizeBlob(activeBackend, chunk, rate);
            if (generation !== speakGeneration) return;
            scheduleSinglePrefetch(activeBackend, upcomingChunk, rate);
            await playBlob(blob, generation);
          }
        } else {
          await speakSystemChunk(chunk, lang, rate, activeBackend.voiceUri, generation);
        }
      } catch (err) {
        if (generation !== speakGeneration) return;
        cleanupAudio();
        options.onError?.(err instanceof Error ? err.message : String(err));
        return;
      }
    }

    if (generation === speakGeneration) {
      cleanupAudio();
      options.onEnd?.();
    }
  })();
}

function blockTextRange(root: HTMLElement, block: HTMLElement): TextParagraph | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let first: Text | null = null;
  let last: Text | null = null;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = node as Text;
    if (!text.data) continue;
    if (!first) first = text;
    last = text;
  }
  if (!first || !last) return null;
  const start = nodePointToOffset(root, first, 0);
  const end = nodePointToOffset(root, last, last.data.length);
  if (start === null || end === null || end <= start) return null;
  const text = root.textContent?.slice(start, end) ?? "";
  if (!text.trim()) return null;
  return { start, end, text };
}

export function paragraphsFromDom(root: HTMLElement | null, plainText: string): TextParagraph[] {
  if (root) {
    const blocks = Array.from(
      root.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre")
    ) as HTMLElement[];
    const paragraphs = blocks
      .map((block) => blockTextRange(root, block))
      .filter((item): item is TextParagraph => item !== null);
    if (paragraphs.length > 0) return paragraphs;
  }
  return splitParagraphs(plainText);
}

export function splitParagraphs(plainText: string): TextParagraph[] {
  const paragraphs: TextParagraph[] = [];
  const matcher = /\S[\s\S]*?(?=\n\s*\n|\n|$)/g;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(plainText))) {
    const raw = match[0];
    const text = raw.trim();
    if (!text) continue;
    const lead = raw.length - raw.trimStart().length;
    paragraphs.push({
      start: match.index + lead,
      end: match.index + lead + text.length,
      text,
    });
  }
  if (paragraphs.length === 0 && plainText.trim()) {
    paragraphs.push({
      start: 0,
      end: plainText.length,
      text: plainText.trim(),
    });
  }
  return paragraphs;
}

export function paragraphIndexAt(paragraphs: TextParagraph[], offset: number): number {
  if (paragraphs.length === 0) return 0;
  const found = paragraphs.findIndex((paragraph) => offset >= paragraph.start && offset < paragraph.end);
  if (found >= 0) return found;
  const next = paragraphs.findIndex((paragraph) => paragraph.start >= offset);
  return next >= 0 ? next : paragraphs.length - 1;
}
