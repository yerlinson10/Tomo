import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  BookDetail,
  BookFormat,
  BookSummary,
  ChapterContent,
  SearchHit,
} from "../types/book";
import type { BookAnnotations, Bookmark, Highlight } from "../types/annotation";
import type {
  DownloadProgressEvent,
  ExternalFileEvent,
  GutendexSearchResult,
  OpdsCatalog,
  OpdsFeedResult,
} from "../types/catalog";

export function resolveLocalAssetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (
    path.startsWith("http://") ||
    path.startsWith("https://") ||
    path.startsWith("data:") ||
    path.startsWith("asset:")
  ) {
    return path;
  }
  let localPath = path;
  if (localPath.startsWith("file:///")) {
    const rest = localPath.slice("file:///".length);
    // Windows drive path (file:///C:/...) vs Unix absolute path (file:///data/...)
    localPath = /^[A-Za-z]:/.test(rest) ? rest : `/${rest}`;
  } else if (localPath.startsWith("file://")) {
    localPath = localPath.slice("file://".length);
  }
  try {
    return convertFileSrc(localPath);
  } catch {
    return localPath;
  }
}

export const api = {
  // Library
  listBooks: (onlyFavorites?: boolean) =>
    invoke<BookSummary[]>("list_books", { onlyFavorites: onlyFavorites ?? false }),
  getBookDetail: (bookId: string) =>
    invoke<BookDetail>("get_book_detail", { bookId }),
  importBookFromUri: (uri: string, fileName?: string | null) =>
    invoke<BookSummary>("import_book_from_uri", { uri, fileName: fileName ?? null }),
  startImportBook: (uri: string, fileName?: string | null) =>
    invoke<string>("start_import_book", { uri, fileName: fileName ?? null }),
  toggleFavorite: (bookId: string) =>
    invoke<boolean>("toggle_favorite", { bookId }),
  deleteBook: (bookId: string) => invoke<void>("delete_book", { bookId }),

  // Reader
  getChapter: (bookId: string, chapterIndex: number) =>
    invoke<ChapterContent>("get_chapter", { bookId, chapterIndex }),
  updateReadingProgress: (
    bookId: string,
    chapterIndex: number,
    charOffset: number,
    progress: number
  ) =>
    invoke<void>("update_reading_progress", {
      bookId,
      chapterIndex,
      charOffset,
      progress,
    }),
  renderPdfPage: (bookId: string, pageNumber: number, widthPx: number) =>
    invoke<string>("render_pdf_page", { bookId, pageNumber, widthPx }),

  // Annotations
  listBookAnnotations: (bookId: string) =>
    invoke<BookAnnotations>("list_book_annotations", { bookId }),
  addBookmark: (
    bookId: string,
    chapterIndex: number,
    charOffset: number,
    label: string
  ) =>
    invoke<Bookmark>("add_bookmark", {
      bookId,
      chapterIndex,
      charOffset,
      label,
    }),
  deleteBookmark: (bookmarkId: string) =>
    invoke<void>("delete_bookmark", { bookmarkId }),
  addHighlight: (
    bookId: string,
    chapterIndex: number,
    startOffset: number,
    endOffset: number,
    selectedText: string,
    color: string,
    note: string
  ) =>
    invoke<Highlight>("add_highlight", {
      bookId,
      chapterIndex,
      startOffset,
      endOffset,
      selectedText,
      color,
      note,
    }),
  updateHighlight: (highlightId: string, color: string, note: string) =>
    invoke<Highlight>("update_highlight", { highlightId, color, note }),
  deleteHighlight: (highlightId: string) =>
    invoke<void>("delete_highlight", { highlightId }),

  // Search (FTS5)
  searchInBook: (bookId: string, query: string, limit = 50) =>
    invoke<SearchHit[]>("search_in_book", { bookId, query, limit }),
  searchLibrary: (query: string, limit = 50) =>
    invoke<SearchHit[]>("search_library", { query, limit }),

  // Remote & OPDS
  searchGutendex: (query: string, page = 1, language?: string | null) =>
    invoke<GutendexSearchResult>("search_gutendex", {
      query,
      page,
      language: language ?? null,
    }),
  searchOpenLibrary: (query: string, page = 1, language?: string | null) =>
    invoke<GutendexSearchResult>("search_openlibrary", {
      query,
      page,
      language: language ?? null,
    }),
  searchRemoteBooks: (query: string, page = 1, language?: string | null) =>
    invoke<GutendexSearchResult>("search_remote_books", {
      query,
      page,
      language: language ?? null,
    }),
  listOpdsCatalogs: () => invoke<OpdsCatalog[]>("list_opds_catalogs"),
  addOpdsCatalog: (name: string, url: string) =>
    invoke<OpdsCatalog>("add_opds_catalog", { name, url }),
  deleteOpdsCatalog: (catalogId: string) =>
    invoke<void>("delete_opds_catalog", { catalogId }),
  fetchOpdsFeed: (feedUrl: string) =>
    invoke<OpdsFeedResult>("fetch_opds_feed", { feedUrl }),
  downloadRemoteBook: (
    downloadId: string,
    title: string,
    url: string,
    format: BookFormat
  ) =>
    invoke<void>("download_remote_book", { downloadId, title, url, format }),
  consumePendingExternalFile: () =>
    invoke<ExternalFileEvent | null>("consume_pending_external_file"),
};

export const events = {
  onDownloadProgress: (
    cb: (payload: DownloadProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<DownloadProgressEvent>("download-progress", (e) => cb(e.payload)),
  onExternalFileReceived: (
    cb: (payload: ExternalFileEvent) => void
  ): Promise<UnlistenFn> =>
    listen<ExternalFileEvent>("external-file-received", (e) => cb(e.payload)),
  onAndroidBackPressed: (cb: () => void): Promise<UnlistenFn> =>
    listen<void>("android-back-pressed", () => cb()),
};
