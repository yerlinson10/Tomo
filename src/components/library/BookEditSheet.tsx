import { ImagePlus } from "lucide-react";
import { useEffect, useState } from "react";
import type { BookMetadataPatch, BookSummary } from "../../types/book";
import { BottomSheet } from "../layout/BottomSheet";
import { SelectField } from "../ui/SelectField";
import { BookCover } from "./BookCard";

const LANGUAGES = [
  { value: "", label: "Sin especificar" },
  { value: "es", label: "Español" },
  { value: "en", label: "Inglés" },
  { value: "fr", label: "Francés" },
  { value: "pt", label: "Portugués" },
  { value: "de", label: "Alemán" },
  { value: "it", label: "Italiano" },
];

interface BookEditSheetProps {
  book: BookSummary | null;
  onClose: () => void;
  onSave: (patch: BookMetadataPatch) => Promise<void>;
  onChangeCover: () => Promise<void>;
}

export function BookEditSheet({
  book,
  onClose,
  onSave,
  onChangeCover,
}: BookEditSheetProps) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [series, setSeries] = useState("");
  const [language, setLanguage] = useState("");
  const [bookNote, setBookNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!book) return;
    setTitle(book.title);
    setAuthor(book.author);
    setSeries(book.series);
    setLanguage(book.language);
    setBookNote(book.bookNote);
    setError(null);
  }, [book]);

  return (
    <BottomSheet open={book !== null} onClose={onClose} title="Editar libro">
      {book && (
        <div className="space-y-3 pb-2">
          <div className="flex items-center gap-3">
            <BookCover
              title={book.title}
              author={book.author}
              format={book.format}
              coverPath={book.coverPath}
              size="md"
            />
            <button
              type="button"
              onClick={() => void onChangeCover()}
              className="btn-soft flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium"
            >
              <ImagePlus className="h-4 w-4" />
              Cambiar portada
            </button>
          </div>

          <Field label="Título" value={title} onChange={setTitle} />
          <Field label="Autor" value={author} onChange={setAuthor} />
          <Field label="Serie" value={series} onChange={setSeries} />
          <SelectField
            label="Idioma"
            value={language}
            onChange={setLanguage}
            options={
              language && !LANGUAGES.some((item) => item.value === language)
                ? [...LANGUAGES, { value: language, label: language }]
                : LANGUAGES
            }
          />
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted">Anotación</span>
            <textarea
              value={bookNote}
              onChange={(e) => setBookNote(e.target.value)}
              rows={3}
              className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg outline-none"
            />
          </label>

          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              setError(null);
              void onSave({ title, author, series, language, bookNote })
                .then(onClose)
                .catch((e) => setError(e instanceof Error ? e.message : String(e)))
                .finally(() => setSaving(false));
            }}
            className="btn-primary w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
          >
            {saving ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg outline-none"
      />
    </label>
  );
}
