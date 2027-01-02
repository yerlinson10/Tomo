export interface UpdateManifest {
  version: string;
  versionCode: number;
  notes: string;
  apkUrl: string;
  sha256: string;
  minSdk: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  updateAvailable: boolean;
  manifest: UpdateManifest | null;
}

export interface UpdateProgressEvent {
  stage: string;
  bytesDownloaded: number;
  totalBytes: number | null;
  version: string | null;
  error: string | null;
}

export interface DownloadedUpdate {
  version: string;
  apkPath: string;
  sha256: string;
}

export type UpdateUiStatus =
  | "idle"
  | "checking"
  | "upToDate"
  | "downloading"
  | "ready"
  | "installing"
  | "error";
