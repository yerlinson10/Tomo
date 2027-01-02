import { AnimatePresence, motion } from "framer-motion";
import {
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  FilePlus2,
  FileText,
  Heart,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAndroidBack } from "../../hooks/useAndroidBack";
import {
  COLLECTION_ICONS,
  getCollectionIconComponent,
  loadCollectionIcons,
  saveCollectionIcon,
  type CollectionIconId,
} from "../../lib/collectionIcons";
import type { Collection } from "../../types/book";
import { ConfirmDeleteModal } from "../ui/FeedbackModal";

export type SmartCollectionFilter = "all" | "favorites" | "read" | "epub" | "pdf";

interface CollectionsViewProps {
  open: boolean;
  mode: "manage" | "assign";
  collections: Collection[];
  counts: {
    all: number;
    favorites: number;
    read: number;
    epub: number;
    pdf: number;
  };
  onClose: () => void;
  onCreate: (name: string) => Promise<Collection | void>;
  onRename: (collectionId: string, name: string) => Promise<void>;
  onDelete: (collectionId: string) => Promise<void>;
  onSelectSmartFilter: (filter: SmartCollectionFilter) => void;
  onSelectCollection: (collection: Collection) => void;
}

export function CollectionsView({
  open,
  mode,
  collections,
  counts,
  onClose,
  onCreate,
  onRename,
  onDelete,
  onSelectSmartFilter,
  onSelectCollection,
}: CollectionsViewProps) {
  const [iconMap, setIconMap] = useState<Record<string, CollectionIconId>>(() =>
    loadCollectionIcons()
  );
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIcon, setNewIcon] = useState<CollectionIconId>("bookmark");
  const [saving, setSaving] = useState(false);

  // Modo Editar (renombrar, cambiar icono y eliminar)
  const [editMode, setEditMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editIcon, setEditIcon] = useState<CollectionIconId>("folder");
  const [pendingDeleteCol, setPendingDeleteCol] = useState<Collection | null>(null);

  const [pickedAssignId, setPickedAssignId] = useState<string | null>(null);

  useAndroidBack(
    () => {
      if (pendingDeleteCol) {
        setPendingDeleteCol(null);
        return true;
      }
      onClose();
      return true;
    },
    open,
    45
  );

  useEffect(() => {
    if (!open) {
      setCreating(false);
      setNewName("");
      setEditMode(false);
      setEditingId(null);
      setPendingDeleteCol(null);
      setPickedAssignId(null);
    } else {
      setIconMap(loadCollectionIcons());
    }
  }, [open]);

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const created = await onCreate(trimmed);
      if (created && created.id) {
        setIconMap(saveCollectionIcon(created.id, newIcon));
        if (mode === "assign") {
          setPickedAssignId(created.id);
        }
      }
      setNewName("");
      setNewIcon("bookmark");
      setCreating(false);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (col: Collection) => {
    setEditingId(col.id);
    setEditName(col.name);
    setEditIcon(iconMap[col.id] ?? "folder");
  };

  const handleSaveEdit = async (col: Collection) => {
    const trimmed = editName.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      if (trimmed !== col.name) {
        await onRename(col.id, trimmed);
      }
      setIconMap(saveCollectionIcon(col.id, editIcon));
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteCol) return;
    const target = pendingDeleteCol;
    setPendingDeleteCol(null);
    await onDelete(target.id);
    if (editingId === target.id) setEditingId(null);
  };

  const smartRows: Array<{
    id: SmartCollectionFilter;
    label: string;
    count: number;
    icon: typeof Heart;
  }> = [
    { id: "favorites", label: "Favoritos", count: counts.favorites, icon: Heart },
    { id: "read", label: "Terminados", count: counts.read, icon: CheckCircle2 },
    { id: "all", label: "Todos los libros", count: counts.all, icon: BookOpen },
    { id: "epub", label: "EPUB", count: counts.epub, icon: BookMarked },
    { id: "pdf", label: "PDF", count: counts.pdf, icon: FileText },
  ];

  const pickedCollection =
    collections.find((c) => c.id === pickedAssignId) ?? null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-40 flex flex-col bg-canvas text-ink"
        >
          {/* Header con espaciado superior cómodo */}
          <header
            className="border-b border-border bg-canvas px-4 pb-3.5"
            style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.9rem)" }}
          >
            <div className="mx-auto flex max-w-2xl items-center justify-between">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-0.5 text-sm font-medium text-ink-muted active:opacity-70"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Volver</span>
              </button>

              <h2 className="text-[15px] font-bold text-ink">
                {mode === "assign" ? "Añadir a colección" : "Colecciones"}
              </h2>

              {collections.length > 0 && mode === "manage" ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditMode((v) => !v);
                    setEditingId(null);
                  }}
                  className="text-sm font-semibold text-brand active:opacity-70"
                >
                  {editMode ? "Listo" : "Editar"}
                </button>
              ) : (
                <span className="w-12" />
              )}
            </div>
          </header>

          {/* Lista de colecciones */}
          <main className="flex-1 overflow-y-auto px-4 pb-28">
            <div className="mx-auto max-w-2xl divide-y divide-border pt-2">
              {mode === "manage" &&
                !editMode &&
                smartRows.map(({ id, label, count, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSelectSmartFilter(id);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between py-3.5 text-left transition-opacity active:opacity-70"
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-ink">
                      <Icon className="h-[18px] w-[18px] text-ink-muted" />
                      <span>{label}</span>
                    </span>
                    <span className="tabular-nums text-xs font-medium text-ink-subtle">
                      {count}
                    </span>
                  </button>
                ))}

              {collections.map((col) => {
                const IconComp = getCollectionIconComponent(iconMap[col.id]);
                const isSelected = mode === "assign" && pickedAssignId === col.id;
                const isEditingThis = editMode && editingId === col.id;

                return (
                  <div key={col.id}>
                    <div className="flex items-center justify-between gap-2 py-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (editMode) {
                            if (editingId === col.id) setEditingId(null);
                            else startEditing(col);
                            return;
                          }
                          if (mode === "assign") {
                            setPickedAssignId(col.id);
                            return;
                          }
                          onSelectCollection(col);
                          onClose();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity active:opacity-70"
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            isSelected
                              ? "bg-brand text-brand-fg"
                              : "bg-surface-raised text-brand"
                          }`}
                        >
                          <IconComp className="h-4 w-4" />
                        </span>
                        <span
                          className={`truncate text-sm font-medium ${
                            isSelected ? "font-semibold text-brand" : "text-ink"
                          }`}
                        >
                          {col.name}
                        </span>
                      </button>

                      {editMode ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              editingId === col.id
                                ? setEditingId(null)
                                : startEditing(col)
                            }
                            aria-label={`Editar ${col.name}`}
                            className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:text-brand"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteCol(col)}
                            aria-label={`Eliminar ${col.name}`}
                            className="btn-icon flex h-8 w-8 items-center justify-center rounded-full text-rust"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ) : isSelected ? (
                        <Check className="h-4 w-4 shrink-0 text-brand" strokeWidth={2.5} />
                      ) : (
                        <span className="tabular-nums shrink-0 text-xs font-medium text-ink-subtle">
                          {col.bookCount}
                        </span>
                      )}
                    </div>

                    {/* Editor inline: renombrar + cambiar icono */}
                    {isEditingThis && (
                      <div className="mb-3 space-y-3 rounded-[var(--radius-card)] border border-border bg-surface-raised p-3.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit(col);
                          }}
                          placeholder="Nombre de la colección…"
                          className="w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                        />

                        <div>
                          <p className="mb-2 text-[11px] font-medium text-ink-muted">
                            Icono
                          </p>
                          <div className="grid grid-cols-6 gap-2">
                            {COLLECTION_ICONS.map(({ id, label, icon: PickerIcon }) => {
                              const active = editIcon === id;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  title={label}
                                  onClick={() => setEditIcon(id)}
                                  className={`flex h-10 items-center justify-center rounded-xl border transition-transform active:scale-95 ${
                                    active
                                      ? "border-brand bg-brand-soft text-brand"
                                      : "border-border bg-canvas text-ink-muted"
                                  }`}
                                >
                                  <PickerIcon className="h-4 w-4" />
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="btn-soft flex-1 rounded-full py-2 text-xs font-semibold"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={!editName.trim() || saving}
                            onClick={() => void handleSaveEdit(col)}
                            className="btn-primary flex-1 rounded-full py-2 text-xs font-semibold disabled:opacity-50"
                          >
                            Guardar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Fila + Nueva colección */}
              {!editMode && (
                <div className="py-2">
                  {!creating ? (
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      className="flex w-full items-center gap-3 py-2.5 text-left text-sm font-semibold text-brand active:opacity-70"
                    >
                      <Plus className="h-[18px] w-[18px]" strokeWidth={2.3} />
                      <span>Nueva colección</span>
                    </button>
                  ) : (
                    <div className="my-2 space-y-3 rounded-[var(--radius-card)] border border-border bg-surface-raised p-3.5">
                      <input
                        type="text"
                        autoFocus
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleCreate();
                        }}
                        placeholder="Nombre de la colección…"
                        className="w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                      />

                      <div>
                        <p className="mb-2 text-[11px] font-medium text-ink-muted">
                          Elige un icono
                        </p>
                        <div className="grid grid-cols-6 gap-2">
                          {COLLECTION_ICONS.map(({ id, label, icon: PickerIcon }) => {
                            const active = newIcon === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                title={label}
                                onClick={() => setNewIcon(id)}
                                className={`flex h-10 items-center justify-center rounded-xl border transition-transform active:scale-95 ${
                                  active
                                    ? "border-brand bg-brand-soft text-brand"
                                    : "border-border bg-canvas text-ink-muted"
                                }`}
                              >
                                <PickerIcon className="h-4 w-4" />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCreating(false);
                            setNewName("");
                          }}
                          className="btn-soft flex-1 rounded-full py-2 text-xs font-semibold"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={!newName.trim() || saving}
                          onClick={() => void handleCreate()}
                          className="btn-primary flex-1 rounded-full py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          Crear
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </main>

          {mode === "assign" && (
            <div className="safe-bottom border-t border-border bg-canvas px-4 py-3">
              <div className="mx-auto max-w-2xl">
                <button
                  type="button"
                  disabled={!pickedCollection}
                  onClick={() => {
                    if (pickedCollection) {
                      onSelectCollection(pickedCollection);
                    }
                  }}
                  className="btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-45"
                >
                  <FilePlus2 className="h-4 w-4" />
                  <span>
                    {pickedCollection
                      ? `Añadir a “${pickedCollection.name}”`
                      : "Selecciona una colección"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Confirmación al eliminar colección */}
          <ConfirmDeleteModal
            open={pendingDeleteCol !== null}
            title="¿Eliminar colección?"
            description={
              pendingDeleteCol
                ? `Se eliminará “${pendingDeleteCol.name}”. Tus libros seguirán en tu biblioteca.`
                : ""
            }
            onCancel={() => setPendingDeleteCol(null)}
            onConfirm={() => void handleConfirmDelete()}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
