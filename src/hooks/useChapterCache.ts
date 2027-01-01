import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/ipc";
import type { ChapterContent } from "../types/book";

const MAX_CACHE_ENTRIES = 4;

/**
 * Race-safe LRU chapter cache that resets cleanly when `bookId` changes,
 * discards out-of-order responses, and silently prefetches both adjacent
 * chapters (`idx + 1` and `idx - 1`).
 */
export function useChapterCache(bookId: string, totalChapters: number) {
  const cacheRef = useRef<Map<number, ChapterContent>>(new Map());
  const loadSeqRef = useRef(0);
  const bookIdRef = useRef(bookId);
  const [chapter, setChapter] = useState<ChapterContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clear cache and reset state whenever the active book changes
  useEffect(() => {
    bookIdRef.current = bookId;
    cacheRef.current.clear();
    loadSeqRef.current += 1;
    setChapter(null);
    setError(null);
  }, [bookId]);

  const putCache = (idx: number, data: ChapterContent) => {
    const map = cacheRef.current;
    if (map.has(idx)) map.delete(idx);
    map.set(idx, data);
    while (map.size > MAX_CACHE_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
  };

  const prefetch = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= totalChapters) return;
      if (cacheRef.current.has(idx)) return;
      const targetBook = bookId;
      void api
        .getChapter(targetBook, idx)
        .then((data) => {
          if (bookIdRef.current === targetBook) {
            putCache(idx, data);
          }
        })
        .catch(() => {
          // Silent prefetch failure
        });
    },
    [bookId, totalChapters]
  );

  const loadChapter = useCallback(
    async (idx: number, force = false): Promise<ChapterContent | null> => {
      if (idx < 0 || idx >= totalChapters) return null;
      const seq = ++loadSeqRef.current;
      const targetBook = bookId;
      setError(null);

      if (!force && cacheRef.current.has(idx)) {
        const hit = cacheRef.current.get(idx)!;
        putCache(idx, hit);
        setChapter(hit);
        prefetch(idx + 1);
        prefetch(idx - 1);
        return hit;
      }

      setLoading(true);
      try {
        const data = await api.getChapter(targetBook, idx);
        if (seq !== loadSeqRef.current || bookIdRef.current !== targetBook) {
          return null;
        }
        putCache(idx, data);
        setChapter(data);
        prefetch(idx + 1);
        prefetch(idx - 1);
        return data;
      } catch (e) {
        if (seq === loadSeqRef.current && bookIdRef.current === targetBook) {
          setError(e instanceof Error ? e.message : String(e));
        }
        return null;
      } finally {
        if (seq === loadSeqRef.current && bookIdRef.current === targetBook) {
          setLoading(false);
        }
      }
    },
    [bookId, totalChapters, prefetch]
  );

  const updateCurrentChapterAnnotations = useCallback(
    (updater: (prev: ChapterContent) => ChapterContent) => {
      setChapter((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        putCache(next.chapterIndex, next);
        return next;
      });
    },
    []
  );

  const clearCache = useCallback(() => {
    cacheRef.current.clear();
  }, []);

  return {
    chapter,
    loading,
    error,
    loadChapter,
    updateCurrentChapterAnnotations,
    clearCache,
  };
}
