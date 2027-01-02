export type BookFormat = "epub" | "txt" | "md" | "docx" | "pdf";

export interface BookSummary {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  coverPath: string | null;
  filePath: string;
  totalChapters: number;
  currentChapter: number;
  currentOffset: number;
  progress: number;
  isFavorite: boolean;
  addedAt: number;
  lastReadAt: number | null;
  series: string;
  language: string;
  bookNote: string;
  isRead: boolean;
}

export interface BookMetadataPatch {
  title: string;
  author: string;
  series: string;
  language: string;
  bookNote: string;
}

export interface Collection {
  id: string;
  name: string;
  bookCount: number;
  createdAt: number;
}

export interface DictionarySense {
  pos: string;
  definition: string;
}

export interface DictionaryEntry {
  word: string;
  language: string;
  source: string;
  senses: DictionarySense[];
}

export interface DictionaryPackStatus {
  id: string;
  label: string;
  installed: boolean;
  entryCount: number;
  downloadedAt: number | null;
}

export interface TtsVoiceStatus {
  id: string;
  label: string;
  language: string;
  quality: string;
  sizeMb: number;
  installed: boolean;
  engine?: "kokoro" | "piper" | string;
  modelPath: string | null;
  tokensPath: string | null;
  dataDir: string | null;
  voicesPath?: string | null;
  speakerId?: number | null;
  kokoroLang?: string | null;
}

export interface OnlineTtsVoice {
  id: string;
  label: string;
  language: string;
  gender: string;
  region: string;
}

export interface ChapterAudioInfo {
  bookId: string;
  chapterIndex: number;
  filePath: string;
  voiceId: string;
  voiceLabel: string;
  rate: number;
  sizeBytes: number;
  createdAt: number;
}

export interface ChapterAudioProgressEvent {
  bookId: string;
  chapterIndex: number;
  currentChunk: number;
  totalChunks: number;
  stage: "generating" | "ready" | "error";
  error: string | null;
}

export interface TtsVoiceDownloadEvent {
  voiceId: string;
  stage: "downloading" | "extracting" | "ready" | "error";
  bytesDownloaded: number;
  totalBytes: number | null;
  error: string | null;
}

export interface ChapterMeta {
  chapterIndex: number;
  title: string;
  charCount: number;
}

export interface BookDetail {
  book: BookSummary;
  toc: ChapterMeta[];
}

export interface ChapterContent {
  bookId: string;
  chapterIndex: number;
  title: string;
  contentHtml: string;
  plainText: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
}

export interface SearchHit {
  bookId: string;
  bookTitle: string;
  chapterIndex: number;
  chapterTitle: string;
  snippet: string;
  matchOffset: number;
}

import type { Bookmark, Highlight } from "./annotation";
