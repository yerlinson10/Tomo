import { useCallback, useEffect, useRef, useState } from "react";
import { api, events } from "../lib/ipc";
import type {
  DownloadedUpdate,
  UpdateManifest,
  UpdateProgressEvent,
  UpdateUiStatus,
} from "../types/update";

const POSTPONE_KEY = "tomo.update.postponed.session";
const LAST_SEEN_KEY = "tomo.app.lastSeenVersion";
const RECHECK_MS = 6 * 60 * 60 * 1000;

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage failures
  }
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures
  }
}

export function useAppUpdate(readerOpen: boolean) {
  const [currentVersion, setCurrentVersion] = useState<string>("");
  const [status, setStatus] = useState<UpdateUiStatus>("idle");
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [downloaded, setDownloaded] = useState<DownloadedUpdate | null>(null);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [updatedNotice, setUpdatedNotice] = useState<string | null>(null);
  const lastCheckRef = useRef(0);
  const checkingRef = useRef(false);

  const postponedVersion = manifest?.version ?? downloaded?.version ?? null;
  const [postponeNonce, setPostponeNonce] = useState(0);
  const isPostponed =
    postponeNonce >= 0 &&
    postponedVersion !== null &&
    readSession(POSTPONE_KEY) === postponedVersion;

  const maybeOpenSheet = useCallback(
    (version: string) => {
      if (readerOpen) return;
      if (readSession(POSTPONE_KEY) === version) return;
      setSheetOpen(true);
    },
    [readerOpen]
  );

  const downloadManifest = useCallback(
    async (next: UpdateManifest) => {
      setStatus("downloading");
      setError(null);
      setManifest(next);
      const result = await api.downloadUpdate(next);
      setDownloaded(result);
      setStatus("ready");
      maybeOpenSheet(result.version);
      return result;
    },
    [maybeOpenSheet]
  );

  const checkNow = useCallback(
    async (manual = false) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      if (manual) setStatus("checking");
      setError(null);
      try {
        const version = currentVersion || (await api.getAppVersion());
        if (!currentVersion) setCurrentVersion(version);

        const cached = await api.getCachedUpdate().catch(() => null);
        if (cached) {
          setDownloaded(cached);
          setStatus("ready");
        }

        const result = await api.checkForUpdate();
        lastCheckRef.current = Date.now();
        if (!result.updateAvailable || !result.manifest) {
          if (!cached) {
            setManifest(null);
            setDownloaded(null);
            setStatus("upToDate");
          }
          return;
        }

        setManifest(result.manifest);
        if (cached && cached.version === result.manifest.version) {
          setStatus("ready");
          maybeOpenSheet(cached.version);
          return;
        }
        await downloadManifest(result.manifest);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (manual) {
          setError(message);
          setStatus("error");
        } else {
          setStatus((prev) => (prev === "ready" || prev === "downloading" ? prev : "idle"));
        }
      } finally {
        checkingRef.current = false;
      }
    },
    [currentVersion, downloadManifest, maybeOpenSheet]
  );

  useEffect(() => {
    let cancelled = false;
    void api
      .getAppVersion()
      .then((version) => {
        if (cancelled) return;
        setCurrentVersion(version);
        const lastSeen = readLocal(LAST_SEEN_KEY);
        if (lastSeen && lastSeen !== version) {
          setUpdatedNotice(version);
        }
        writeLocal(LAST_SEEN_KEY, version);
      })
      .catch(() => {
        // Browser preview fallback
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    events
      .onUpdateProgress((payload) => {
        setProgress(payload);
        if (payload.stage === "error") {
          setError(payload.error || "No se pudo descargar la actualización");
          setStatus("error");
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
  }, []);

  useEffect(() => {
    void checkNow(false);
  }, [checkNow]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckRef.current < RECHECK_MS) return;
      void checkNow(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [checkNow]);

  useEffect(() => {
    if (!readerOpen && status === "ready" && downloaded && !isPostponed) {
      setSheetOpen(true);
    }
  }, [downloaded, isPostponed, readerOpen, status]);

  const postpone = useCallback(() => {
    const version = downloaded?.version ?? manifest?.version;
    if (version) writeSession(POSTPONE_KEY, version);
    setPostponeNonce((n) => n + 1);
    setSheetOpen(false);
  }, [downloaded?.version, manifest?.version]);

  const install = useCallback(async () => {
    if (!downloaded) return;
    setStatus("installing");
    setError(null);
    try {
      const allowed = await api.canInstallPackages();
      if (!allowed) {
        await api.requestInstallPermission();
        setStatus("ready");
        setError("Activa el permiso para instalar apps de Tomo y vuelve a pulsar Instalar.");
        return;
      }
      await api.installUpdate(downloaded.apkPath);
      setStatus("ready");
    } catch (e) {
      setStatus("ready");
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [downloaded]);

  const openSheet = useCallback(() => {
    setSheetOpen(true);
  }, []);

  const dismissNotice = useCallback(() => {
    setUpdatedNotice(null);
  }, []);

  return {
    currentVersion,
    status,
    manifest,
    downloaded,
    progress,
    error,
    sheetOpen,
    updatedNotice,
    postponed: isPostponed,
    readerBannerVisible: readerOpen && status === "ready" && !isPostponed,
    checkNow,
    postpone,
    install,
    openSheet,
    dismissNotice,
    setSheetOpen,
  };
}
