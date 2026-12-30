import { tokenize, words } from "./tokens";
import type { CourseText } from "./types";

type Lemmatize = (form: string) => string | null;
export type Coverage = { ratio: number; unknown: string[] };

/** Anteil bekannter Wörter. Eigennamen (gross geschrieben und nicht im Wörterbuch) zählen als bekannt. */
export function coverage(text: string, known: ReadonlySet<string>, lemma: Lemmatize): Coverage {
  const tokens = tokenize(text).filter((t) => t.word);
  const unknown = new Set<string>();
  let ok = 0;
  for (const { text: w } of tokens) {
    const l = lemma(w);
    if (l === null ? /^\p{Lu}/u.test(w) : known.has(l)) ok++;
    else unknown.add(l ?? w.toLowerCase());
  }
  return { ratio: tokens.length ? ok / tokens.length : 0, unknown: [...unknown] };
}

export const TARGET = 0.95;
export const MINIMUM = 0.85;
/**
 * Wählt den anspruchsvollsten ungelesenen Text mit mindestens 95 % bekannten Wörtern.
 * Gibt es keinen, den leichtesten ab 85 %. Darunter ist ein Text kein verständlicher Input mehr.
 */
export function pickText(texts: CourseText[], known: ReadonlySet<string>, lemma: Lemmatize, lastRead: ReadonlyMap<string, number>) {
  const rated = texts.map((text) => ({ text, ...coverage(text.body, known, lemma), read: lastRead.get(text.id) ?? 0 }));
  const good = rated.filter((r) => r.ratio >= TARGET).sort((a, b) => a.read - b.read || a.ratio - b.ratio);
  if (good.length && good[0].read === 0) return good[0];
  const near = rated.filter((r) => r.ratio >= MINIMUM && r.read === 0).sort((a, b) => b.ratio - a.ratio);
  return near[0] ?? good[0] ?? null;
}
/** Vollständig bekannte Sätze für Diktat, Übersetzung und Hören. */
export const isReadable = (sv: string, known: ReadonlySet<string>, lemma: Lemmatize) =>
  words(sv).length >= 3 && coverage(sv, known, lemma).ratio === 1;
