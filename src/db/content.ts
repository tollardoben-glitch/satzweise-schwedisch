import { Dictionary, type RawDictionary } from "@/core/dictionary";
import type { CourseText, Sentence, Word } from "@/core/types";
import type { AppDb } from "./db";

/** Erhöhen, wenn public/content neu gebaut wurde. Lernstände bleiben dabei erhalten. */
export const CONTENT_VERSION = 1;
export type RawWord = { l: string; p: string; a: string | null; f: string[]; d: string[]; x: string[]; s: [string, string][]; r: number };
export const wordId = (lemma: string) => `sv:${lemma}`;

export async function importCourse(db: AppDb, words: RawWord[], sentences: [string, string, string][]) {
  await db.transaction("rw", db.words, db.sentences, db.settings, async () => {
    const old = new Map((await db.words.toArray()).map((w) => [w.id, w]));
    const known = (await db.settings.get("app"))?.value as { knownRank?: number | null } | undefined;
    await db.sentences.bulkPut(sentences.map(([id, sv, de]): Sentence => ({ id, sv, de, source: "kurs" })));
    await db.words.bulkPut(
      // Aus dem Reader übernommene Kurswörter behalten ihren eigenen Satz.
      words.filter((w) => old.get(wordId(w.l))?.source !== "reader").map((w): Word => {
        const id = wordId(w.l);
        const status = old.get(id)?.status ?? (w.r <= (known?.knownRank ?? 0) ? "angenommen" : "neu");
        return { id, lemma: w.l, pos: w.p, article: w.a, forms: w.f, de: w.d, alt: w.x, rank: w.r, sentences: w.s, source: "kurs", status };
      }),
    );
    await db.settings.put({ key: "contentVersion", value: CONTENT_VERSION });
  });
}

async function load<T>(file: string): Promise<T> {
  const res = await fetch(`/content/sv/${file}?v=${CONTENT_VERSION}`);
  if (!res.ok) throw new Error(`Inhalte konnten nicht geladen werden (${file}, ${res.status})`);
  return (await res.json()) as T;
}
let ready: Promise<void> | null = null;
export function ensureCourse(db: AppDb): Promise<void> {
  ready ??= (async () => {
    if ((await db.settings.get("contentVersion"))?.value === CONTENT_VERSION) return;
    const [words, sentences] = await Promise.all([load<RawWord[]>("words.json"), load<[string, string, string][]>("sentences.json")]);
    await importCourse(db, words, sentences);
  })().catch((e: unknown) => {
    ready = null;
    throw e;
  });
  return ready;
}
let dictionary: Promise<Dictionary> | null = null;
export function loadDictionary(): Promise<Dictionary> {
  dictionary ??= load<RawDictionary>("dict.json").then((raw) => new Dictionary(raw)).catch((e: unknown) => {
    dictionary = null;
    throw e;
  });
  return dictionary;
}
let texts: Promise<CourseText[]> | null = null;
export function loadTexts(): Promise<CourseText[]> {
  texts ??= load<CourseText[]>("texts.json").catch((e: unknown) => {
    texts = null;
    throw e;
  });
  return texts;
}
