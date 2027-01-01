import { nodePointToOffset } from "./offsets";

export interface SpeakOptions {
  rate?: number;
  voiceUri?: string;
  lang?: string;
  onEnd?: () => void;
  onBoundary?: (charIndex: number, charLength: number) => void;
}

export interface TextParagraph {
  start: number;
  end: number;
  text: string;
}

let speakGeneration = 0;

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
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  return window.speechSynthesis.speaking && !window.speechSynthesis.paused;
}

export function stopSpeaking() {
  speakGeneration += 1;
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
}

export function speakText(text: string, options: SpeakOptions = {}) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const spoken = text.replace(/\s+/g, " ").trim();
  if (!spoken) {
    options.onEnd?.();
    return;
  }
  const generation = ++speakGeneration;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(spoken);
  const lang = options.lang || "es-ES";
  utterance.rate = options.rate ?? 1;
  utterance.pitch = 1;
  utterance.lang = lang;
  const voice = pickBestVoice(window.speechSynthesis.getVoices(), lang, options.voiceUri);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang || lang;
  }
  utterance.onboundary = (event) => {
    if (generation !== speakGeneration) return;
    options.onBoundary?.(event.charIndex, event.charLength || 0);
  };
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

export function wordRangeAt(text: string, index: number): { start: number; length: number } {
  if (!text) return { start: 0, length: 0 };
  const safe = Math.max(0, Math.min(index, text.length - 1));
  let start = safe;
  while (start > 0 && /\S/.test(text[start - 1] ?? "")) start -= 1;
  let end = safe;
  while (end < text.length && /\S/.test(text[end] ?? "")) end += 1;
  return { start, length: Math.max(1, end - start) };
}

export function collapsedIndexToSource(source: string, collapsedIndex: number): number {
  if (collapsedIndex <= 0) {
    const first = source.search(/\S/);
    return first >= 0 ? first : 0;
  }
  let seen = 0;
  let i = 0;
  while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
  while (i < source.length && seen < collapsedIndex) {
    if (/\s/.test(source[i] ?? "")) {
      while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
      seen += 1;
      continue;
    }
    i += 1;
    seen += 1;
  }
  return Math.min(i, source.length);
}
