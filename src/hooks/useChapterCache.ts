import { useCallback, useRef, useState } from "react";
import { api } from "../lib/ipc";
import type { ChapterContent } from "../types/book";

const MAX_CACHE_ENTRIES = 3;

/**
 * Small LRU chapter cache that keeps only the active chapter and prefetches
 * the next chapter silently to avoid sending full books across the IPC bridge.
 */
export function useChapterCache(bookId: string, totalChapters: number) {
  const cacheRef = useRef<Map<number, ChapterContent>>(new Map());
  const [chapter, setChapter] = useState<ChapterContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      void api
        .getChapter(bookId, idx)
        .then((data) => putCache(idx, data))
        .catch(() => {
          // Silent prefetch failure
        });
    },
    [bookId, totalChapters]
  );

  const loadChapter = useCallback(
    async (idx: number, force = false): Promise<ChapterContent | null> => {
      if (idx < 0 || idx >= totalChapters) return null;
      setError(null);

      if (!force && cacheRef.current.has(idx)) {
        const hit = cacheRef.current.get(idx)!;
        putCache(idx, hit);
        setChapter(hit);
        prefetch(idx + 1);
        return hit;
      }

      setLoading(true);
      try {
        const data = await api.getChapter(bookId, idx);
        putCache(idx, data);
        setChapter(data);
        prefetch(idx + 1);
        return data;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        setLoading(false);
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
