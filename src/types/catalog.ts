import type { BookFormat } from "./book";

export interface RemoteBook {
  sourceId: string;
  title: string;
  author: string;
  coverUrl: string | null;
  downloadUrl: string;
  format: BookFormat;
  language: string | null;
  description?: string | null;
  subjects?: string[];
  downloadCount?: number | null;
  publishYear?: number | null;
}

export interface OpdsCatalog {
  id: string;
  name: string;
  url: string;
  addedAt: number;
}

export interface OpdsNavLink {
  title: string;
  url: string;
}

export interface OpdsFeedResult {
  title: string;
  books: RemoteBook[];
  navLinks: OpdsNavLink[];
  searchUrl?: string | null;
}

export interface GutendexSearchResult {
  results: RemoteBook[];
  hasNext: boolean;
}

export type DownloadStage = "downloading" | "processing" | "ready" | "error";

export interface DownloadProgressEvent {
  downloadId: string;
  sourceKey?: string;
  title: string;
  stage: DownloadStage;
  bytesDownloaded: number;
  totalBytes: number | null;
  bookId: string | null;
  error: string | null;
}

export interface ExternalFileEvent {
  uri: string;
  fileName?: string | null;
}
