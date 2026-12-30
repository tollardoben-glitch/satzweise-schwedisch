import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Good } from "@/core/scheduler";
import { DAY } from "@/core/time";
import { exportBackup, importBackup, parseBackup } from "@/db/backup";
import { importCourse, type RawWord, wordId } from "@/db/content";
import { AppDb } from "@/db/db";
import { addError, advanceCard, answerCard, getSettings, knownLemmas, nextNewWords, nextStep, pickSentence, saveReaderWord, saveSettings, setKnownRank, startSession } from "@/db/repo";

const load = <T,>(f: string) => JSON.parse(readFileSync(`public/content/sv/${f}`, "utf8")) as T;
const words = load<RawWord[]>("words.json").slice(0, 120), all = load<[string, string, string][]>("sentences.json");
const ids = new Set(words.flatMap((w) => w.s.map((s) => s[0]))), sents = all.filter((s) => ids.has(s[0]));
const now = new Date(2026, 0, 10, 12).getTime();
let db: AppDb, n = 0;
beforeEach(async () => { db = new AppDb(`test-${n++}`); await importCourse(db, words, sents); });
afterEach(() => db.delete());

async function answer(id: string, at: number, rating = Good) {
  const word = (await db.words.get(id))!, s = (await pickSentence(db, word))!;
  return { card: await answerCard(db, { word, rating, now: at, retention: 0.9, review: { sentenceId: s.sentence.id, input: s.form, expected: s.form, outcome: "richtig", durationMs: 5000 } }), sentence: s.sentence.id };
}
describe("Lernstand", () => {
  it("speichert Karte, Antwort und Wortstatus gemeinsam", async () => {
    const [w] = await nextNewWords(db, 1);
    await answer(w.id, now);
    expect((await db.words.get(w.id))?.status).toBe("lernend");
    expect(await db.reviews.toArray()).toMatchObject([{ cardId: w.id, elapsedDays: 0, stateBefore: 0 }]);
    await answer(w.id, now + 3 * DAY);
    expect((await db.reviews.toArray())[1].elapsedDays).toBeCloseTo(3);
  });
  it("wechselt den Satz von Mal zu Mal", async () => {
    const w = words.find((x) => x.s.length >= 3)!;
    const used = [];
    for (let i = 0; i < 3; i++) used.push((await answer(wordId(w.l), now + i * DAY)).sentence);
    expect(new Set(used).size).toBe(3);
  });
  it("setzt das Startniveau, ohne gelernte Wörter anzufassen", async () => {
    const [w] = await nextNewWords(db, 1);
    await answer(w.id, now);
    await setKnownRank(db, 50);
    expect(await db.words.where("status").equals("angenommen").count()).toBe(49);
    expect((await nextNewWords(db, 1))[0].rank).toBe(51);
    await setKnownRank(db, 0);
    expect(await db.words.where("status").equals("angenommen").count()).toBe(0);
    expect((await db.words.get(w.id))?.status).toBe("lernend");
  });
  it("behält den Lernstand, wenn der Kurs aktualisiert wird", async () => {
    const [w] = await nextNewWords(db, 1);
    await answer(w.id, now);
    await importCourse(db, words, sents);
    expect((await db.words.get(w.id))?.status).toBe("lernend");
  });
});
describe("Session", () => {
  it("startet einmal, lässt sich fortsetzen und endet", async () => {
    await setKnownRank(db, 60);
    const s = await startSession(db, now, { hasText: true, hasTask: true });
    expect(s.queue.filter((q) => q.kind === "neu")).toHaveLength(8);
    expect(s.queue.filter((q) => q.kind === "stichprobe")).toHaveLength(2);
    expect(s.steps).toEqual(["karten", "text", "aufgabe"]);
    await advanceCard(db, s.id, { item: s.queue[0], rating: 1, again: true });
    const resumed = await startSession(db, now + 1000, { hasText: true, hasTask: true });
    expect(resumed).toMatchObject({ id: s.id, position: 1, answered: 1, correct: 0 });
    expect(resumed.queue).toHaveLength(11);
    for (let i = 0; i < 3; i++) await nextStep(db, s.id, now);
    expect((await db.sessions.get(s.id))?.finishedAt).toBe(now);
  });
  it("nimmt fällige Fehler auf", async () => {
    await addError(db, { type: "Satzbau", wrong: "I dag jag äter", right: "I dag äter jag", explanation: "", origin: "diktat" }, now - 2 * DAY);
    expect((await startSession(db, now, { hasText: false, hasTask: false })).steps).toEqual(["karten", "fehler"]);
  });
  it("führt gleiche Fehler zusammen", async () => {
    for (const wrong of ["Jag gå", "Jag gått", "Jag går"]) await addError(db, { type: "Grammatik", wrong, right: "Jag går", explanation: "", origin: "karte" }, now);
    expect(await db.errors.toArray()).toMatchObject([{ wrong: "Jag gått" }]);
  });
  it("führt Wörter aus dem Reader als Nächstes ein", async () => {
    const o = { lemma: "sommarstuga", form: "sommarstugan", de: ["das Sommerhaus"], entry: null, sentence: "Vi åker till sommarstugan.", sentenceDe: null };
    expect(await saveReaderWord(db, o)).toBe("neu");
    expect((await nextNewWords(db, 1))[0].lemma).toBe("sommarstuga");
    await answer(wordId("sommarstuga"), now);
    expect(await saveReaderWord(db, o)).toBe("vorhanden");
  });
});
describe("Sicherung", () => {
  it("stellt auf einem anderen Gerät denselben Stand her", async () => {
    await setKnownRank(db, 40); await saveSettings(db, { minutes: 30 });
    const [w] = await nextNewWords(db, 1);
    await answer(w.id, now); await answer(w.id, now + 600_000);
    await saveReaderWord(db, { lemma: "sommarstuga", form: "sommarstugan", de: ["das Sommerhaus"], entry: null, sentence: "Vi åker till sommarstugan.", sentenceDe: null });
    await addError(db, { type: "Satzbau", wrong: "a", right: "b", explanation: "", origin: "diktat" }, now);
    await startSession(db, now, { hasText: true, hasTask: true });
    const json = JSON.stringify(await exportBackup(db));
    const other = new AppDb(`test-anders-${n}`);
    await importCourse(other, words, sents);
    await answerCard(other, { word: (await other.words.get(wordId(words[5].l)))!, rating: 1, now, retention: 0.9, review: { sentenceId: "x", input: "", expected: "", outcome: "falsch", durationMs: 1 } });
    await importBackup(other, parseBackup(json));
    const strip = (b: Awaited<ReturnType<typeof exportBackup>>) => ({ ...b, exportedAt: "" });
    expect(strip(await exportBackup(other))).toEqual(strip(JSON.parse(json)));
    expect(await knownLemmas(other)).toEqual(await knownLemmas(db));
    expect((await getSettings(other)).minutes).toBe(30);
    expect((await other.words.get(wordId(words[5].l)))?.status).not.toBe("lernend");
    await other.delete();
  });
  it("lehnt kaputte Dateien ab", async () => {
    expect(() => parseBackup("kein json")).toThrow("kein gültiges JSON");
    expect(() => parseBackup("{}")).toThrow("keine gültige Sicherung");
    const b = await exportBackup(db);
    expect(() => parseBackup(JSON.stringify({ ...b, cards: [{ id: "x" }] }))).toThrow("cards.0");
  });
  it("lässt den alten Stand unberührt, wenn der Import mittendrin scheitert", async () => {
    const [w] = await nextNewWords(db, 1);
    await answer(w.id, now);
    const b = await exportBackup(db);
    await expect(importBackup(db, { ...b, cards: [], usage: [{ id: {} } as never] })).rejects.toThrow();
    expect(await db.cards.count()).toBe(1);
  });
});
