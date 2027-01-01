import { useCallback, useEffect, useRef, useState } from "react";
import { api, events } from "../lib/ipc";
import type { BookFormat } from "../types/book";
import type { DownloadProgressEvent } from "../types/catalog";

export interface TrackedDownload extends DownloadProgressEvent {
  sourceKey?: string;
}

export function useDownloads(onBookReady?: (bookId: string) => void) {
  const [downloads, setDownloads] = useState<TrackedDownload[]>([]);
  const sourceByIdRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    events
      .onDownloadProgress((ev) => {
        const sourceKey = sourceByIdRef.current.get(ev.downloadId);
        setDownloads((prev) => {
          const rest = prev.filter((d) => d.downloadId !== ev.downloadId);
          return [{ ...ev, sourceKey }, ...rest].slice(0, 6);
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
    async (
      title: string,
      url: string,
      format: BookFormat,
      sourceKey?: string
    ) => {
      // Prevent duplicate concurrent downloads of the exact same edition
      let alreadyActive = false;
      setDownloads((prev) => {
        if (
          sourceKey &&
          prev.some(
            (d) =>
              d.sourceKey === sourceKey &&
              (d.stage === "downloading" || d.stage === "processing")
          )
        ) {
          alreadyActive = true;
          return prev;
        }
        return prev;
      });
      if (alreadyActive) return;

      const downloadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      if (sourceKey) {
        sourceByIdRef.current.set(downloadId, sourceKey);
      }
      setDownloads((prev) => [
        {
          downloadId,
          sourceKey,
          title,
          stage: "downloading",
          bytesDownloaded: 0,
          totalBytes: null,
          bookId: null,
          error: null,
        },
        ...prev,
      ]);
      try {
        await api.downloadRemoteBook(downloadId, title, url, format);
      } catch (e) {
        setDownloads((prev) =>
          prev.map((d) =>
            d.downloadId === downloadId
              ? {
                  ...d,
                  stage: "error",
                  error: e instanceof Error ? e.message : String(e),
                }
              : d
          )
        );
      }
    },
    []
  );

  const dismiss = useCallback((downloadId: string) => {
    sourceByIdRef.current.delete(downloadId);
    setDownloads((prev) => prev.filter((d) => d.downloadId !== downloadId));
  }, []);

  return { downloads, startDownload, dismiss };
}
