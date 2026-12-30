import { Again, Good, Hard } from "./scheduler";

export type Outcome = "richtig" | "akzent" | "tippfehler" | "form" | "synonym" | "falsch";
export const normalize = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\s:-]/gu, " ").replace(/\s+/g, " ").trim();
const fold = (s: string) => s.replace(/aa/g, "a").normalize("NFD").replace(/\p{M}/gu, "");

/** Damerau-Levenshtein (Vertauschung benachbarter Buchstaben zählt als ein Fehler). */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

const plain = (de: string) => de.toLowerCase().replace(/^(der|die|das|sich) /, "").replace(/ \(.*\)$/, "");
export type AnswerContext = {
  lemma: string;
  translations: string[];
  lookup: (form: string) => { lemma: string; de: string[] } | null;
};

export function checkAnswer(input: string, expected: string, ctx: AnswerContext): Outcome {
  const got = normalize(input), want = normalize(expected);
  if (!got) return "falsch";
  if (got === want) return "richtig";
  const hit = ctx.lookup(got);
  if (hit?.lemma === ctx.lemma) return "form";
  if (hit) {
    const mine = new Set(ctx.translations.map(plain));
    return hit.de.some((d) => mine.has(plain(d))) ? "synonym" : "falsch";
  }
  if (fold(got) === fold(want)) return "akzent";
  const allowed = want.length >= 9 ? 2 : want.length >= 4 ? 1 : 0;
  return distance(got, want) <= allowed ? "tippfehler" : "falsch";
}

/** Vorschlag für die FSRS-Bewertung. Die lernende Person kann ihn immer übersteuern. */
export function suggestRating(outcome: Outcome, hinted: boolean): number {
  if (outcome === "falsch" || outcome === "synonym") return Again;
  if (hinted || outcome === "form" || outcome === "akzent") return Hard;
  return Good;
}

/** Prüft eine deutsche Bedeutung (Einstufungstest). Artikel und Gross-/Kleinschreibung sind egal. */
export function checkMeaning(input: string, accepted: string[]): boolean {
  const clean = (s: string) => plain(normalize(s.replace(/\(.*?\)/g, " "))).replace(/ß/g, "ss");
  const got = clean(input);
  return got.length > 0 && accepted.some((a) => {
    const want = clean(a);
    return got === want || (want.length >= 5 && distance(got, want) <= 1);
  });
}
