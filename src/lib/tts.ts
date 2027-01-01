import type { TtsVoiceStatus } from "../types/book";
import { nodePointToOffset } from "./offsets";

export interface OfflineVoiceConfig {
  modelPath: string;
  tokensPath: string;
  dataDir: string;
}

export interface SpeakOptions {
  rate?: number;
  voiceUri?: string;
  lang?: string;
  offlineVoice?: OfflineVoiceConfig | null;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface TextParagraph {
  start: number;
  end: number;
  text: string;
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
let activeNativeCallbacks: {
  id: number;
  onEnd?: () => void;
  onError?: (message: string) => void;
} | null = null;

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

export function resolveOfflineVoice(
  voices: TtsVoiceStatus[],
  preferredId: string
): TtsVoiceStatus | null {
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
  return {
    modelPath: voice.modelPath,
    tokensPath: voice.tokensPath,
    dataDir: voice.dataDir,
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

export function isSpeaking(): boolean {
  if (nativeSpeaking) return true;
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  return window.speechSynthesis.speaking && !window.speechSynthesis.paused;
}

export function stopSpeaking() {
  speakGeneration += 1;
  activeNativeCallbacks = null;
  nativeSpeaking = false;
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

export function speakText(text: string, options: SpeakOptions = {}) {
  const spoken = text.replace(/\s+/g, " ").trim();
  if (!spoken) {
    options.onEnd?.();
    return;
  }

  const generation = ++speakGeneration;
  const lang = options.lang || "es-ES";
  const rate = options.rate ?? 1;
  const bridge = getAndroidBridge();

  if (bridge) {
    ensureNativeEventListener();
    activeNativeCallbacks = {
      id: generation,
      onEnd: () => {
        if (generation === speakGeneration) options.onEnd?.();
      },
      onError: (msg) => {
        if (generation === speakGeneration) options.onError?.(msg);
      },
    };
    nativeSpeaking = true;
    try {
      if (options.offlineVoice) {
        bridge.speakPiper(
          generation,
          options.offlineVoice.modelPath,
          options.offlineVoice.tokensPath,
          options.offlineVoice.dataDir,
          spoken,
          rate
        );
      } else {
        bridge.speakSystem(generation, spoken, lang, rate);
      }
    } catch (e) {
      activeNativeCallbacks = null;
      nativeSpeaking = false;
      options.onError?.(e instanceof Error ? e.message : String(e));
    }
    return;
  }

  if (typeof window === "undefined" || !window.speechSynthesis) {
    options.onError?.("La síntesis de voz no está disponible en este dispositivo.");
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(spoken);
  utterance.rate = rate;
  utterance.pitch = 1;
  utterance.lang = lang;
  const voice = pickBestVoice(window.speechSynthesis.getVoices(), lang, options.voiceUri);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang || lang;
  }
  utterance.onend = () => {
    if (generation !== speakGeneration) return;
    options.onEnd?.();
  };
  utterance.onerror = () => {
    if (generation !== speakGeneration) return;
    options.onEnd?.();
  };
  window.speechSynthesis.speak(utterance);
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
