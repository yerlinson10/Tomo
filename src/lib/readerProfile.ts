import type { BookSummary } from "../types/book";
import type { RemoteBook } from "../types/catalog";

export interface ProfileQuery {
  query: string;
  label: string;
  reason: string;
  weight: number;
  kind: "author" | "genre" | "popular";
}

export interface ReaderProfile {
  topAuthors: Array<{ name: string; weight: number }>;
  topGenres: Array<{ id: string; label: string; query: string; weight: number }>;
  preferredLanguage: string;
  summaryText: string;
  queryPlan: ProfileQuery[];
  signature: string;
}

interface GenreRule {
  id: string;
  label: string;
  query: string;
  pattern: RegExp;
}

const GENRE_RULES: GenreRule[] = [
  {
    id: "mystery",
    label: "Misterio y crimen",
    query: "mystery",
    pattern:
      /crimen|castigo|misterio|detective|sherlock|doyle|poe|christie|asesin|suspenso|intriga|policial|crime|murder|noir/,
  },
  {
    id: "drama",
    label: "Novela psicológica",
    query: "psychological fiction",
    pattern:
      /dostoyev|dostoev|tolst|tolstoi|kafka|camus|hesse|miserables|hugo|chejov|chekhov|balzac|flaubert|dickens|bronte|austen/,
  },
  {
    id: "philosophy",
    label: "Filosofía",
    query: "philosophy",
    pattern:
      /filosof|plat[oó]n|arist[oó]teles|nietzsche|s[eé]neca|marco aurelio|kant|estoic|spinoza|descartes|schopenhauer|ensayo|ethics|meditaciones/,
  },
  {
    id: "scifi",
    label: "Ciencia ficción",
    query: "science fiction",
    pattern:
      /verne|wells|asimov|bradbury|orwell|huxley|distop|espacio|futuro|marte|tiempo|robots|sci-fi|science fiction/,
  },
  {
    id: "history",
    label: "Historia",
    query: "history",
    pattern:
      /historia|guerra|imperio|revoluci|roma|grecia|cr[oó]nica|biograf|napole|medieval|history|war/,
  },
  {
    id: "adventure",
    label: "Aventura",
    query: "adventure",
    pattern:
      /aventura|isla|tesoro|viaje|mosquetero|mar|pirata|odisea|quijote|stevenson|dumas|melville|london|adventure/,
  },
  {
    id: "poetry",
    label: "Poesía y teatro",
    query: "poetry",
    pattern:
      /poes[ií]a|poema|verso|shakespeare|lorca|neruda|b[eé]cquer|tragedia|teatro|soneto|poetry|drama/,
  },
  {
    id: "classics",
    label: "Clásicos",
    query: "classics",
    pattern:
      /cl[aá]sic|literatura|novela|cuento|relato|antolog|tomo|borges|cort[aá]zar|rulfo|cervantes|garc[ií]a m[aá]rquez/,
  },
];

function cleanAuthorName(raw: string): string {
  const first = raw.split(/[,;&/]/)[0]?.trim() ?? "";
  if (!first || first.length < 3) return "";
  const lower = first.toLowerCase();
  if (
    lower.includes("desconocido") ||
    lower.includes("unknown") ||
    lower === "anonimo" ||
    lower === "anónimo" ||
    lower === "pdf" ||
    lower === "epub"
  ) {
    return "";
  }
  return first;
}

/**
 * Construye un perfil de lector ponderado a partir de toda la biblioteca:
 * recencia, progreso de lectura, favoritos, libros terminados, autores e idioma.
 */
export function buildReaderProfile(books: BookSummary[]): ReaderProfile {
  const now = Date.now();
  const authorWeights = new Map<string, { name: string; weight: number }>();
  const genreWeights = new Map<string, number>();
  const langWeights = new Map<string, number>();

  for (const book of books) {
    let weight = 1.0;

    // Profundidad de lectura
    weight += Math.min(1, Math.max(0, book.progress)) * 1.8;
    if (book.isRead) weight += 1.2;
    if (book.isFavorite) weight += 2.2;

    // Recencia (últimos 30 días pesan más)
    const lastTouch = book.lastReadAt ?? book.addedAt;
    if (lastTouch) {
      const daysAgo = Math.max(0, (now - lastTouch) / (1000 * 60 * 60 * 24));
      weight += Math.max(0, 2.4 * Math.exp(-daysAgo / 14));
    }

    // Autor
    const author = cleanAuthorName(book.author);
    if (author) {
      const key = author.toLowerCase();
      const prev = authorWeights.get(key);
      authorWeights.set(key, {
        name: prev?.name ?? author,
        weight: (prev?.weight ?? 0) + weight,
      });
    }

    // Idioma
    const lang = book.language?.slice(0, 2).toLowerCase();
    if (lang && ["es", "en", "fr", "pt"].includes(lang)) {
      langWeights.set(lang, (langWeights.get(lang) ?? 0) + weight);
    }

    // Géneros inferidos
    const corpus = `${book.title} ${book.author} ${book.series} ${book.bookNote}`.toLowerCase();
    let matchedAny = false;
    for (const rule of GENRE_RULES) {
      if (rule.pattern.test(corpus)) {
        genreWeights.set(rule.id, (genreWeights.get(rule.id) ?? 0) + weight);
        matchedAny = true;
      }
    }
    if (!matchedAny) {
      genreWeights.set("classics", (genreWeights.get("classics") ?? 0) + weight * 0.6);
    }
  }

  const topAuthors = [...authorWeights.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const topGenres = GENRE_RULES.map((rule) => ({
    id: rule.id,
    label: rule.label,
    query: rule.query,
    weight: genreWeights.get(rule.id) ?? 0,
  }))
    .filter((g) => g.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);

  const preferredLanguage =
    [...langWeights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "es";

  // Plan de consultas combinado: intercala autores + géneros + populares para variedad real
  const queryPlan: ProfileQuery[] = [];
  const seenQueries = new Set<string>();

  const pushUnique = (item: ProfileQuery) => {
    const k = item.query.trim().toLowerCase();
    if (seenQueries.has(k)) return;
    seenQueries.add(k);
    queryPlan.push(item);
  };

  const maxLen = Math.max(topAuthors.length, topGenres.length);
  for (let i = 0; i < maxLen; i++) {
    if (topAuthors[i]) {
      pushUnique({
        query: topAuthors[i].name,
        label: topAuthors[i].name,
        reason: `Por tu afinidad con ${topAuthors[i].name}`,
        weight: topAuthors[i].weight * 1.15,
        kind: "author",
      });
    }
    if (topGenres[i]) {
      pushUnique({
        query: topGenres[i].query,
        label: topGenres[i].label,
        reason: `Porque lees ${topGenres[i].label.toLowerCase()}`,
        weight: topGenres[i].weight,
        kind: "genre",
      });
    }
  }

  // Semillas adicionales de respaldo para que el scroll infinito nunca se agote
  pushUnique({
    query: "classics",
    label: "Clásicos",
    reason: "Clásicos recomendados",
    weight: 0.9,
    kind: "genre",
  });
  pushUnique({
    query: "fiction",
    label: "Ficción",
    reason: "Ficción destacada",
    weight: 0.8,
    kind: "genre",
  });
  pushUnique({
    query: "",
    label: "Populares",
    reason: "Lo más leído del catálogo",
    weight: 0.7,
    kind: "popular",
  });

  // Resumen legible del perfil
  const authorSummary = topAuthors
    .slice(0, 2)
    .map((a) => a.name.split(" ").pop() ?? a.name)
    .join(", ");
  const genreSummary = topGenres
    .slice(0, 2)
    .map((g) => g.label)
    .join(" · ");

  const summaryText =
    authorSummary && genreSummary
      ? `Basado en ${authorSummary} · ${genreSummary}`
      : authorSummary
      ? `Basado en ${authorSummary} y tus lecturas`
      : genreSummary
      ? `Basado en tu gusto por ${genreSummary.toLowerCase()}`
      : "Selección curada para empezar";

  const signature = `${preferredLanguage}|${topAuthors
    .map((a) => a.name)
    .join(",")}|${topGenres.map((g) => g.id).join(",")}`;

  return {
    topAuthors,
    topGenres,
    preferredLanguage,
    summaryText,
    queryPlan,
    signature,
  };
}

/**
 * Puntúa un libro remoto según qué tanto encaja con el perfil del lector.
 */
export function scoreCandidateBook(
  book: RemoteBook,
  profile: ReaderProfile,
  sourceWeight: number
): number {
  let score = sourceWeight;
  const authorLower = (book.author || "").toLowerCase();
  const textLower = `${book.title} ${book.author} ${(book.subjects ?? []).join(" ")}`.toLowerCase();

  for (const a of profile.topAuthors) {
    const last = a.name.split(" ").pop()?.toLowerCase() ?? "";
    if (last.length >= 3 && authorLower.includes(last)) {
      score += a.weight * 0.8;
    }
  }

  for (const g of profile.topGenres) {
    const rule = GENRE_RULES.find((r) => r.id === g.id);
    if (rule && rule.pattern.test(textLower)) {
      score += g.weight * 0.5;
    }
  }

  if (book.language && book.language.toLowerCase().startsWith(profile.preferredLanguage)) {
    score += 1.2;
  }
  if (book.coverUrl) {
    score += 0.6;
  }
  if (book.downloadCount && book.downloadCount > 50) {
    score += Math.min(1.0, Math.log10(book.downloadCount) * 0.25);
  }

  return score;
}
