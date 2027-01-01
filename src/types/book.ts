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
