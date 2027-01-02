import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  BookDetail,
  BookFormat,
  BookMetadataPatch,
  BookSummary,
  ChapterAudioInfo,
  ChapterAudioProgressEvent,
  ChapterContent,
  Collection,
  DictionaryEntry,
  DictionaryPackStatus,
  OnlineTtsVoice,
  SearchHit,
  TtsVoiceDownloadEvent,
  TtsVoiceStatus,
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
  deleteBooks: (bookIds: string[]) => invoke<void>("delete_books", { bookIds }),
  updateBookMetadata: (bookId: string, patch: BookMetadataPatch) =>
    invoke<BookSummary>("update_book_metadata", { bookId, patch }),
  setBookRead: (bookId: string, isRead: boolean) =>
    invoke<BookSummary>("set_book_read", { bookId, isRead }),
  setBooksRead: (bookIds: string[], isRead: boolean) =>
    invoke<void>("set_books_read", { bookIds, isRead }),
  updateBookCover: (bookId: string, uri: string) =>
    invoke<BookSummary>("update_book_cover", { bookId, uri }),
  listCollections: () => invoke<Collection[]>("list_collections"),
  createCollection: (name: string) =>
    invoke<Collection>("create_collection", { name }),
  renameCollection: (collectionId: string, name: string) =>
    invoke<Collection>("rename_collection", { collectionId, name }),
  deleteCollection: (collectionId: string) =>
    invoke<void>("delete_collection", { collectionId }),
  listCollectionBooks: (collectionId: string) =>
    invoke<BookSummary[]>("list_collection_books", { collectionId }),
  addBooksToCollection: (collectionId: string, bookIds: string[]) =>
    invoke<void>("add_books_to_collection", { collectionId, bookIds }),
  removeBooksFromCollection: (collectionId: string, bookIds: string[]) =>
    invoke<void>("remove_books_from_collection", { collectionId, bookIds }),
  listBookCollectionIds: (bookId: string) =>
    invoke<string[]>("list_book_collection_ids", { bookId }),
  listDictionaryPacks: () => invoke<DictionaryPackStatus[]>("list_dictionary_packs"),
  lookupDictionary: (word: string, language?: string | null) =>
    invoke<DictionaryEntry | null>("lookup_dictionary", {
      word,
      language: language ?? null,
    }),
  downloadDictionaryPack: (packId: string) =>
    invoke<DictionaryPackStatus>("download_dictionary_pack", { packId }),
  deleteDictionaryPack: (packId: string) =>
    invoke<void>("delete_dictionary_pack", { packId }),
  listTtsVoices: () => invoke<TtsVoiceStatus[]>("list_tts_voices"),
  listOnlineTtsVoices: () => invoke<OnlineTtsVoice[]>("list_online_tts_voices"),
  downloadTtsVoice: (voiceId: string) =>
    invoke<TtsVoiceStatus>("download_tts_voice", { voiceId }),
  deleteTtsVoice: (voiceId: string) =>
    invoke<void>("delete_tts_voice", { voiceId }),
  synthesizeTtsAudio: (voiceId: string, text: string, speed: number) =>
    invoke<ArrayBuffer>("synthesize_tts_audio", { voiceId, text, speed }),
  synthesizeOnlineTtsAudio: (voiceId: string, text: string, speed: number) =>
    invoke<ArrayBuffer>("synthesize_online_tts_audio", { voiceId, text, speed }),
  getChapterAudioStatus: (bookId: string, chapterIndex: number) =>
    invoke<ChapterAudioInfo | null>("get_chapter_audio_status", { bookId, chapterIndex }),
  listBookAudioChapters: (bookId: string) =>
    invoke<number[]>("list_book_audio_chapters", { bookId }),
  deleteChapterAudio: (bookId: string, chapterIndex: number) =>
    invoke<void>("delete_chapter_audio", { bookId, chapterIndex }),
  generateChapterAudio: (
    bookId: string,
    chapterIndex: number,
    voiceId: string,
    speed: number
  ) =>
    invoke<ChapterAudioInfo>("generate_chapter_audio", {
      bookId,
      chapterIndex,
      voiceId,
      speed,
    }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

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

  getAppVersion: () => invoke<string>("get_app_version"),
  checkForUpdate: () => invoke<import("../types/update").UpdateCheckResult>("check_for_update"),
  downloadUpdate: (manifest: import("../types/update").UpdateManifest) =>
    invoke<import("../types/update").DownloadedUpdate>("download_update", { manifest }),
  canInstallPackages: () => invoke<boolean>("can_install_packages"),
  requestInstallPermission: () => invoke<void>("request_install_permission"),
  installUpdate: (apkPath: string) => invoke<void>("install_update", { apkPath }),
  getCachedUpdate: () =>
    invoke<import("../types/update").DownloadedUpdate | null>("get_cached_update"),
};

export const events = {
  onDownloadProgress: (
    cb: (payload: DownloadProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<DownloadProgressEvent>("download-progress", (e) => cb(e.payload)),
  onTtsVoiceDownload: (
    cb: (payload: TtsVoiceDownloadEvent) => void
  ): Promise<UnlistenFn> =>
    listen<TtsVoiceDownloadEvent>("tts-voice-download", (e) => cb(e.payload)),
  onChapterAudioProgress: (
    cb: (payload: ChapterAudioProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<ChapterAudioProgressEvent>("chapter-audio-progress", (e) => cb(e.payload)),
  onExternalFileReceived: (
    cb: (payload: ExternalFileEvent) => void
  ): Promise<UnlistenFn> =>
    listen<ExternalFileEvent>("external-file-received", (e) => cb(e.payload)),
  onAndroidBackPressed: (cb: () => void): Promise<UnlistenFn> =>
    listen<void>("android-back-pressed", () => cb()),
  onUpdateProgress: (
    cb: (payload: import("../types/update").UpdateProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<import("../types/update").UpdateProgressEvent>("update-progress", (e) => cb(e.payload)),
};
