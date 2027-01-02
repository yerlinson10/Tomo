import { BottomSheet } from "../layout/BottomSheet";
import type { UpdateManifest, UpdateProgressEvent, UpdateUiStatus } from "../../types/update";

interface UpdateSheetProps {
  open: boolean;
  status: UpdateUiStatus;
  manifest: UpdateManifest | null;
  progress: UpdateProgressEvent | null;
  error: string | null;
  onInstall: () => void;
  onPostpone: () => void;
}

function progressLabel(progress: UpdateProgressEvent | null): string {
  if (!progress || progress.stage !== "downloading") return "Descargando la actualización…";
  if (progress.totalBytes && progress.totalBytes > 0) {
    const pct = Math.min(100, Math.round((progress.bytesDownloaded / progress.totalBytes) * 100));
    return `Descargando… ${pct}%`;
  }
  return "Descargando la actualización…";
}

export function UpdateSheet({
  open,
  status,
  manifest,
  progress,
  error,
  onInstall,
  onPostpone,
}: UpdateSheetProps) {
  const version = manifest?.version ?? progress?.version ?? "";
  const pct =
    progress?.totalBytes && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.bytesDownloaded / progress.totalBytes) * 100))
      : null;
  const canInstall = status === "ready" || status === "installing";

  return (
    <BottomSheet open={open} onClose={onPostpone} title="Actualización">
      <div className="space-y-4 pb-2">
        <div>
          <p className="text-base font-semibold text-fg">
            {version ? `Tomo ${version} está lista` : "Hay una nueva versión de Tomo"}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Tu biblioteca, progreso y ajustes se conservan. Android te pedirá confirmar la instalación.
          </p>
        </div>

        {manifest?.notes && (
          <p className="whitespace-pre-wrap rounded-2xl border border-line bg-surface px-3 py-2.5 text-sm leading-relaxed text-fg">
            {manifest.notes}
          </p>
        )}

        {(status === "downloading" || status === "checking") && (
          <div>
            <p className="text-xs text-muted">{progressLabel(progress)}</p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-brand transition-all duration-150"
                style={{ width: `${pct ?? 35}%` }}
              />
            </div>
          </div>
        )}

        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={!canInstall || status === "installing"}
            onClick={onInstall}
            className="btn-primary min-h-11 rounded-2xl py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {status === "installing" ? "Abriendo instalador…" : "Instalar"}
          </button>
          <button
            type="button"
            onClick={onPostpone}
            className="btn-soft min-h-11 rounded-2xl py-2.5 text-sm font-semibold"
          >
            Más tarde
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
