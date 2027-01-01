import { useCallback, useEffect, useState } from "react";
import { api, events } from "../lib/ipc";
import type { BookFormat } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";

export function useDownloads(onBookReady?: (bookId: string) => void) {
  const [downloads, setDownloads] = useState<DownloadProgressEvent[]>([]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    events
      .onDownloadProgress((ev) => {
        setDownloads((prev) => {
          const rest = prev.filter((d) => d.downloadId !== ev.downloadId);
          return [ev, ...rest].slice(0, 6);
        });
        if (ev.stage === "ready" && ev.bookId) {
          onBookReady?.(ev.bookId);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Browser preview fallback
      });
    return () => {
      unlisten?.();
    };
  }, [onBookReady]);

  const startDownload = useCallback(
    async (title: string, url: string, format: BookFormat) => {
      const downloadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setDownloads((prev) => [
        {
          downloadId,
          title,
          stage: "downloading",
          bytesDownloaded: 0,
          totalBytes: null,
          bookId: null,
          error: null,
        },
        ...prev,
      ]);
      await api.downloadRemoteBook(downloadId, title, url, format);
    },
    []
  );

  const dismiss = useCallback((downloadId: string) => {
    setDownloads((prev) => prev.filter((d) => d.downloadId !== downloadId));
  }, []);

  return { downloads, startDownload, dismiss };
}
