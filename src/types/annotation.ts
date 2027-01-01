export type HighlightColor = "yellow" | "green" | "blue" | "pink";

export interface Bookmark {
  id: string;
  bookId: string;
  chapterIndex: number;
  charOffset: number;
  label: string;
  createdAt: number;
}

export interface Highlight {
  id: string;
  bookId: string;
  chapterIndex: number;
  startOffset: number;
  endOffset: number;
  selectedText: string;
  color: HighlightColor | string;
  note: string;
  createdAt: number;
}

export interface BookAnnotations {
  bookmarks: Bookmark[];
  highlights: Highlight[];
}
