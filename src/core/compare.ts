import { normalize } from "./answer";
import type { ErrorType } from "./types";
import { words } from "./tokens";

export type DiffPart = { kind: "gleich" | "fehlt" | "zuviel"; text: string };

/** Wortweiser Vergleich über die längste gemeinsame Teilfolge. */
export function diffWords(got: string, want: string): DiffPart[] {
  const a = words(got), b = words(want);
  const na = a.map(normalize), nb = b.map(normalize);
  const t = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) t[i][j] = na[i] === nb[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: DiffPart[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && na[i] === nb[j]) { out.push({ kind: "gleich", text: b[j] }); i++; j++; }
    else if (i < a.length && (j === b.length || t[i + 1][j] >= t[i][j + 1])) out.push({ kind: "zuviel", text: a[i++] });
    else out.push({ kind: "fehlt", text: b[j++] });
  }
  return out;
}
export const sameSentence = (a: string, b: string) => words(a).map(normalize).join(" ") === words(b).map(normalize).join(" ");

/** Grobe Einordnung ohne KI: Reihenfolge, falsche Form desselben Wortes oder falsches Wort. */
export function classify(got: string, want: string, lemma: (f: string) => string | null): ErrorType {
  const a = words(got).map(normalize), b = words(want).map(normalize);
  if ([...a].sort().join(" ") === [...b].sort().join(" ")) return "Satzbau";
  const extra = a.filter((w) => !b.includes(w)), missing = b.filter((w) => !a.includes(w));
  const lemmas = new Set(missing.map(lemma).filter(Boolean));
  return extra.length > 0 && extra.some((w) => lemmas.has(lemma(w))) ? "Grammatik" : "Wortwahl";
}
