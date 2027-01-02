interface UpdateBannerProps {
  version: string;
  onOpen: () => void;
}

export function UpdateBanner({ version, onOpen }: UpdateBannerProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <button
        type="button"
        onClick={onOpen}
        className="pointer-events-auto flex min-h-11 max-w-md items-center gap-2 rounded-full border border-line bg-elevated px-4 py-2 text-left text-xs font-semibold text-fg shadow-md"
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-brand" aria-hidden="true" />
        Tomo {version} está lista para instalar
      </button>
    </div>
  );
}
