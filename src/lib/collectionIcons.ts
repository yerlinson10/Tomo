import {
  Award,
  Bookmark,
  BookOpen,
  Coffee,
  Compass,
  Feather,
  Folder,
  Globe,
  Heart,
  Sparkles,
  Star,
  Tag,
  type LucideIcon,
} from "lucide-react";

export type CollectionIconId =
  | "folder"
  | "heart"
  | "bookmark"
  | "star"
  | "book"
  | "sparkles"
  | "coffee"
  | "compass"
  | "feather"
  | "globe"
  | "award"
  | "tag";

export const COLLECTION_ICONS: Array<{
  id: CollectionIconId;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "folder", label: "Carpeta", icon: Folder },
  { id: "heart", label: "Favorito", icon: Heart },
  { id: "bookmark", label: "Marcador", icon: Bookmark },
  { id: "star", label: "Estrella", icon: Star },
  { id: "book", label: "Libro", icon: BookOpen },
  { id: "sparkles", label: "Especial", icon: Sparkles },
  { id: "coffee", label: "Calma", icon: Coffee },
  { id: "compass", label: "Explorar", icon: Compass },
  { id: "feather", label: "Escritura", icon: Feather },
  { id: "globe", label: "Mundo", icon: Globe },
  { id: "award", label: "Logro", icon: Award },
  { id: "tag", label: "Etiqueta", icon: Tag },
];

const STORAGE_KEY = "tomo.collection.icons.v1";

export function loadCollectionIcons(): Record<string, CollectionIconId> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CollectionIconId>) : {};
  } catch {
    return {};
  }
}

export function saveCollectionIcon(
  collectionId: string,
  iconId: CollectionIconId
): Record<string, CollectionIconId> {
  const next = { ...loadCollectionIcons(), [collectionId]: iconId };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function getCollectionIconComponent(
  iconId?: CollectionIconId | null
): LucideIcon {
  const found = COLLECTION_ICONS.find((i) => i.id === iconId);
  return found?.icon ?? Folder;
}
