import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkAnswer, checkMeaning, distance, suggestRating } from "@/core/answer";
import { classify, diffWords, sameSentence } from "@/core/compare";
import { coverage, pickText } from "@/core/coverage";
import { Dictionary } from "@/core/dictionary";
import { practiseError } from "@/core/errors";
import { type Answer, estimate, isCognate, isDone, nextRank } from "@/core/placement";
import { trueRetention } from "@/core/progress";
import { Again, Easy, Good, Hard, isMastered, newCard, rate, retrievability, State } from "@/core/scheduler";
import { buildQueue, buildSteps, pickTask, planCards, requeue } from "@/core/session";
import { cloze, sentences, words } from "@/core/tokens";
import { DAY, dayKey } from "@/core/time";
import type { CourseText, LearnerError, Review } from "@/core/types";
import type { RawWord } from "@/db/content";

const content = <T,>(f: string) => JSON.parse(readFileSync(`public/content/sv/${f}`, "utf8")) as T;
const dict = new Dictionary(content("dict.json"));
const T0 = new Date(2026, 0, 10, 12).getTime();
const learn = (id: string, ratings: number[], retention = 0.9) => {
  let c = newCard(id, T0), now = T0;
  for (const r of ratings) { c = rate(c, r, now, retention); now = c.due; }
  return c;
};

describe("FSRS", () => {
  it("führt eine neue Karte über die Lernschritte in die Wiederholung", () => {
    const first = rate(newCard("a", T0), Good, T0, 0.9);
    expect(first.state).toBe(State.Learning);
    expect(first.due - T0).toBeLessThan(DAY);
    expect(learn("a", [Good, Good]).state).toBe(State.Review);
  });
  it("vergrössert die Abstände bei Erfolg und verkürzt sie nach dem Vergessen", () => {
    const ok = learn("a", [Good, Good, Good, Good]);
    expect(ok.stability).toBeGreaterThan(learn("a", [Good, Good, Good]).stability);
    const lapsed = rate(ok, Again, ok.due, 0.9);
    expect(lapsed.state).toBe(State.Relearning);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.stability).toBeLessThan(ok.stability);
  });
  it("plant so, dass die Abrufwahrscheinlichkeit bei Fälligkeit rund 90 % beträgt", () => {
    const c = learn("a", [Good, Good, Good, Good]);
    expect(retrievability(c, c.due)).toBeGreaterThan(0.87);
    expect(retrievability(c, c.due)).toBeLessThan(0.93);
  });
  it("wiederholt bei höherer Zielquote früher", () => {
    const c = learn("a", [Good, Good, Good]);
    expect(rate(c, Good, c.due, 0.95).scheduled_days).toBeLessThan(rate(c, Good, c.due, 0.85).scheduled_days);
  });
  it("ordnet Schwer, Gut, Leicht nach Abstand", () => {
    const c = learn("a", [Good, Good, Good, Good]);
    const [h, g, e] = [Hard, Good, Easy].map((r) => rate(c, r, c.due, 0.9).stability);
    expect(h).toBeLessThan(g); expect(g).toBeLessThan(e);
  });
  it("zählt ein Wort erst ab 21 Tagen Stabilität als sicher", () => {
    const c = learn("a", [Good, Good, Good, Good, Good]);
    expect(isMastered({ ...c, stability: 21 })).toBe(true);
    expect(isMastered({ ...c, stability: 20.9 })).toBe(false);
    expect(isMastered({ ...c, stability: 60, lastRating: Again })).toBe(false);
  });
});

describe("Sessionplanung", () => {
  const base = { minutes: 20, seconds: 10, newPerDay: 8, introducedToday: 0 };
  it("bringt bei wenigen fälligen Karten alle neuen Wörter", () => expect(planCards({ ...base, due: 10 })).toMatchObject({ reviews: 10, fresh: 8 }));
  it("bringt bei vielen fälligen Karten weniger und schliesslich keine neuen", () => {
    expect(planCards({ ...base, due: 60 }).fresh).toBe(3);
    expect(planCards({ ...base, due: 200 })).toMatchObject({ reviews: 72, fresh: 0 });
  });
  it("führt pro Tag nicht mehr neue Wörter ein als eingestellt", () => expect(planCards({ ...base, due: 0, introducedToday: 8 }).fresh).toBe(0));
  it("nimmt bei Rückstau die gefährdetsten Karten", () => {
    const safe = learn("sicher", [Good, Good, Good, Good]), risky = learn("gefährdet", [Good, Good]);
    const q = buildQueue({ due: [safe, risky], reviews: 1, fresh: [], probes: [], now: risky.due + 5 * DAY, random: () => 0.5 });
    expect(q.map((i) => i.wordId)).toEqual(["gefährdet"]);
  });
  it("mischt neue Wörter unter die Wiederholungen, ohne etwas zu verlieren", () => {
    const due = Array.from({ length: 12 }, (_, i) => learn(`w${i}`, [Good, Good]));
    const q = buildQueue({ due, reviews: 12, fresh: ["n1", "n2", "n3"], probes: ["p"], now: T0 + 9 * DAY, random: Math.random });
    expect(new Set(q.map((i) => i.wordId)).size).toBe(16);
    const at = q.flatMap((x, i) => (x.kind === "neu" ? [i] : []));
    expect(at[0]).toBeGreaterThan(0);
    expect(Math.min(...at.slice(1).map((x, i) => x - at[i]))).toBeGreaterThan(3);
  });
  it("bringt falsche Karten mit Abstand wieder, auch am Ende", () => {
    const q = Array.from({ length: 10 }, (_, i) => ({ wordId: `w${i}`, kind: "wiederholung" as const }));
    expect(requeue(q, 0, "x", true)[4].wordId).toBe("x");
    expect(requeue(q, 0, "x", false)[8].wordId).toBe("x");
    expect(requeue(q, 9, "x", true)[10].wordId).toBe("x");
  });
  it("lässt leere Schritte weg und wechselt die Aufgaben", () => {
    expect(buildSteps({ cards: 5, errorsDue: 0, hasText: false, hasTask: true })).toEqual(["karten", "aufgabe"]);
    expect(new Set([0, 1, 2, 3].map((n) => pickTask(n, { listen: true, ai: true }))).size).toBe(4);
    expect([0, 1, 2].map((n) => pickTask(n, { listen: false, ai: false }))).toEqual(["uebersetzen", "uebersetzen", "uebersetzen"]);
  });
  it("beginnt den Lerntag um vier Uhr früh", () => {
    expect(dayKey(new Date(2026, 0, 11, 2).getTime())).toBe("2026-01-10");
    expect(dayKey(new Date(2026, 0, 11, 5).getTime())).toBe("2026-01-11");
  });
});

describe("Antworten", () => {
  const ctx = (lemma: string) => ({ lemma, translations: dict.lookup(lemma)!.de, lookup: (f: string) => dict.lookup(f) });
  it.each([
    ["huset", "huset", "hus", "richtig"], [" Huset ", "huset", "hus", "richtig"], ["hus", "huset", "hus", "form"], ["gick", "går", "gå", "form"],
    ["flicka", "huset", "hus", "falsch"], ["", "huset", "hus", "falsch"], ["manniska", "människa", "människa", "akzent"], ["männsika", "människa", "människa", "tippfehler"],
    ["prata", "tala", "tala", "synonym"], ["har", "här", "här", "falsch"],
  ])("%s statt %s: %s", (input, expected, lemma, outcome) => expect(checkAnswer(input, expected, ctx(lemma))).toBe(outcome));
  it("schlägt passende Bewertungen vor", () => {
    expect([suggestRating("richtig", false), suggestRating("richtig", true), suggestRating("tippfehler", false), suggestRating("form", false), suggestRating("falsch", false)]).toEqual([Good, Hard, Good, Hard, Again]);
  });
  it("prüft deutsche Bedeutungen ohne Artikel, auch mit ß und Tippfehler", () => {
    expect(checkMeaning("Haus", ["das Haus"])).toBe(true);
    expect(checkMeaning("groß", ["gross"])).toBe(true);
    expect(checkMeaning("Entscheidnug", ["die Entscheidung"])).toBe(true);
    expect(checkMeaning("geben", ["geben (es gibt)"])).toBe(true);
    expect(checkMeaning("geben (es gibt)", ["geben (es gibt)"])).toBe(true);
    expect(checkMeaning("Maus", ["das Haus"])).toBe(false);
    expect(checkMeaning("", ["das Haus"])).toBe(false);
  });
  it("zählt Vertauschungen als einen Fehler", () => expect(distance("abcd", "abdc")).toBe(1));
  it("vergleicht Sätze und ordnet Fehler ein", () => {
    expect(sameSentence("jag är här", "Jag är här!")).toBe(true);
    expect(classify("I dag jag äter fisk", "I dag äter jag fisk", dict.lemma)).toBe("Satzbau");
    expect(classify("Jag gå hem", "Jag går hem", dict.lemma)).toBe("Grammatik");
    expect(classify("Jag äter hund", "Jag äter fisk", dict.lemma)).toBe("Wortwahl");
    expect(diffWords("Jag gå hem", "Jag går hem nu").map((p) => p.kind)).toEqual(["gleich", "zuviel", "fehlt", "gleich", "fehlt"]);
  });
  it("behebt einen Fehler erst nach drei richtigen Versuchen", () => {
    let e: LearnerError = { type: "Satzbau", wrong: "a", right: "b", explanation: "", origin: "karte", at: 0, due: 0, streak: 0, resolved: false };
    e = practiseError(e, true, 0); expect(e).toMatchObject({ due: DAY, resolved: false });
    e = practiseError(e, true, 0); expect(e.due).toBe(3 * DAY);
    expect(practiseError(e, false, 0)).toMatchObject({ streak: 0, due: DAY });
    expect(practiseError(e, true, 0).resolved).toBe(true);
  });
});

describe("Texte und Inhalte", () => {
  it("zerlegt Schwedisch mit Umlauten korrekt", () => {
    expect(words("Är du på öl-kväll?")).toEqual(["Är", "du", "på", "öl-kväll"]);
    expect(cloze("Hon har en kattunge och en katt.", "katt")).toEqual({ before: "Hon har en kattunge och en ", after: "." });
    expect(sentences("Hej! Hur mår du? Bra.")).toHaveLength(3);
  });
  it("misst bekannte Wörter über Grundformen, Namen zählen als bekannt", () => {
    const known = new Set(["jag", "se", "hus"]);
    expect(coverage("Jag såg husen.", new Set(["jag", "se", "hus"]), dict.lemma).ratio).toBe(1);
    expect(coverage("Leila ser elefanten.", known, dict.lemma)).toEqual({ ratio: 2 / 3, unknown: ["elefant"] });
  });
  it("wählt Texte ab 95 %, sonst ab 85 %, darunter keinen", () => {
    const known = new Set(["jag", "se", "hus"]);
    const text = (id: string, body: string) => ({ id, body }) as CourseText;
    const easy = text("leicht", "Jag ser hus. ".repeat(10)), near = text("fast", "Jag ser hus. ".repeat(3) + "elefant"), hard = text("schwer", "En elefant sover");
    expect(pickText([hard, near, easy], known, dict.lemma, new Map())?.text.id).toBe("leicht");
    expect(pickText([hard, near, easy], known, dict.lemma, new Map([["leicht", 1]]))?.text.id).toBe("fast");
    expect(pickText([hard], known, dict.lemma, new Map())).toBeNull();
  });
  it("findet Zusammensetzungen", () => expect(dict.compound("skolbok") ?? dict.compound("sommarbil")).not.toBeNull());
  it("hat zu jedem Kurswort eine Übersetzung und einen Satz mit genau dieser Lücke", () => {
    const list = content<RawWord[]>("words.json"), s = new Map(content<[string, string, string][]>("sentences.json").map((x) => [x[0], x]));
    expect(list.length).toBeGreaterThan(2500);
    expect(list.filter((w) => w.d.some((d) => !checkMeaning(d, w.d))).map((w) => w.d)).toEqual([]);
    const broken = list.filter((w) => !w.d.length || !w.s.length || w.s.some(([id, form]) => !s.get(id)?.[2] || !cloze(s.get(id)![1], form)));
    expect(broken.map((w) => w.l)).toEqual([]);
    expect([...s.values()].filter((x) => x[2].includes("ß"))).toEqual([]);
  });
});

describe("Einstufung", () => {
  const ranks = Array.from({ length: 2800 }, (_, i) => i + 16);
  const run = (vocabulary: number) => {
    const a: Answer[] = [];
    while (!isDone(a, 0, 2872)) { const r = nextRank(a, ranks, 2872)!; a.push({ rank: r, correct: r <= vocabulary }); }
    return { ...estimate(a, 2872), n: a.length };
  };
  it.each([150, 600, 1500])("trifft einen Wortschatz von %i ungefähr", (v) => {
    const r = run(v);
    expect(r.estimate).toBeGreaterThan(v * 0.7); expect(r.estimate).toBeLessThan(v * 1.4);
    expect(r.low).toBeLessThanOrEqual(r.estimate); expect(r.high).toBeGreaterThanOrEqual(r.estimate); expect(r.n).toBeLessThanOrEqual(28);
  });
  it("bricht bei völligen Anfängern früh ab und hält die Zeit ein", () => {
    expect(run(0).n).toBe(6);
    expect(isDone([{ rank: 100, correct: true }], 5 * 60_000, 2872)).toBe(true);
  });
  it("überspringt Wörter, die man über Deutsch errät", () => { expect(isCognate("problem", ["das Problem"])).toBe(true); expect(isCognate("flicka", ["das Mädchen"])).toBe(false); });
});

it("misst die Behaltensquote nur an echten Abrufen nach mindestens einem Tag", () => {
  const r = (x: Partial<Review>): Review => ({ cardId: "a", sentenceId: "s", input: "", expected: "", outcome: "richtig", rating: 3, stateBefore: 2, elapsedDays: 3, durationMs: 1, at: 10, ...x });
  expect(trueRetention([r({}), r({ rating: 1 }), r({ elapsedDays: 0.1 }), r({ stateBefore: 1 }), r({ at: 1 })], 5)).toEqual({ total: 2, rate: 0.5 });
  expect(trueRetention([], 0).rate).toBeNull();
});
