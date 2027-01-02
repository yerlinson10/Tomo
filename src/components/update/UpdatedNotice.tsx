interface UpdatedNoticeProps {
  version: string;
  onDismiss: () => void;
}

export function UpdatedNotice({ version, onDismiss }: UpdatedNoticeProps) {
  return (
    <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">
      <div className="flex min-h-11 max-w-md items-center gap-3 rounded-2xl border border-line bg-elevated px-4 py-2.5 text-sm text-fg shadow-md">
        <p className="flex-1">Tomo se actualizó a {version}</p>
        <button
          type="button"
          onClick={onDismiss}
          className="btn-soft min-h-9 rounded-full px-3 text-xs font-semibold"
        >
          Listo
        </button>
      </div>
    </div>
  );
}
