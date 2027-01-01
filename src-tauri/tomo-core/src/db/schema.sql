CREATE TABLE IF NOT EXISTS books (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  author          TEXT NOT NULL DEFAULT '',
  format          TEXT NOT NULL CHECK (format IN ('epub', 'txt', 'md', 'docx', 'pdf')),
  cover_path      TEXT,
  file_path       TEXT NOT NULL,
  total_chapters  INTEGER NOT NULL DEFAULT 0,
  current_chapter INTEGER NOT NULL DEFAULT 0,
  current_offset  INTEGER NOT NULL DEFAULT 0,
  progress        REAL NOT NULL DEFAULT 0.0,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  added_at        INTEGER NOT NULL,
  last_read_at    INTEGER,
  series          TEXT NOT NULL DEFAULT '',
  language        TEXT NOT NULL DEFAULT '',
  book_note       TEXT NOT NULL DEFAULT '',
  is_read         INTEGER NOT NULL DEFAULT 0,
  progress_before_read REAL,
  chapter_before_read  INTEGER,
  offset_before_read   INTEGER
);

CREATE TABLE IF NOT EXISTS chapters (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL,
  title         TEXT NOT NULL,
  content_html  TEXT NOT NULL,
  plain_text    TEXT NOT NULL,
  UNIQUE(book_id, chapter_index)
);

CREATE VIRTUAL TABLE IF NOT EXISTS chapters_fts USING fts5(
  book_id UNINDEXED,
  chapter_index UNINDEXED,
  title,
  plain_text,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS bookmarks (
  id            TEXT PRIMARY KEY,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL,
  char_offset   INTEGER NOT NULL,
  label         TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS highlights (
  id            TEXT PRIMARY KEY,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL,
  start_offset  INTEGER NOT NULL,
  end_offset    INTEGER NOT NULL,
  selected_text TEXT NOT NULL,
  color         TEXT NOT NULL DEFAULT 'yellow',
  note          TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  CHECK (end_offset > start_offset)
);

CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id, chapter_index);
CREATE INDEX IF NOT EXISTS idx_bookmarks_book ON bookmarks(book_id, chapter_index);
CREATE INDEX IF NOT EXISTS idx_highlights_book ON highlights(book_id, chapter_index);

CREATE TABLE IF NOT EXISTS opds_catalogs (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  url        TEXT NOT NULL UNIQUE,
  added_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_books (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  added_at      INTEGER NOT NULL,
  PRIMARY KEY (collection_id, book_id)
);

CREATE TABLE IF NOT EXISTS dictionary_entries (
  pack_id     TEXT NOT NULL,
  word        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  PRIMARY KEY (pack_id, word)
);

CREATE TABLE IF NOT EXISTS dictionary_packs (
  id            TEXT PRIMARY KEY,
  label         TEXT NOT NULL,
  entry_count   INTEGER NOT NULL DEFAULT 0,
  downloaded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collection_books_book ON collection_books(book_id);
CREATE INDEX IF NOT EXISTS idx_dictionary_word ON dictionary_entries(word);
