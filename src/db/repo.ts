import type { Dictionary, Entry } from "@/core/dictionary";
import { isKnown, newCard, rate, State } from "@/core/scheduler";
import { buildQueue, buildSteps, planCards, requeue, secondsPerReview, shuffle } from "@/core/session";
import { DAY, dayKey, dayStart } from "@/core/time";
import { defaultSettings, settingsSchema, type LearnerError, type QueueItem, type Review, type Sentence, type Session, type Settings, type Word } from "@/core/types";
import { wordId } from "./content";
import type { AppDb } from "./db";

export async function getSettings(db: AppDb): Promise<Settings> {
  const parsed = settingsSchema.safeParse({ ...defaultSettings, ...((await db.settings.get("app"))?.value as object | undefined) });
  return parsed.success ? parsed.data : defaultSettings;
}
export async function saveSettings(db: AppDb, patch: Partial<Settings>) {
  await db.transaction("rw", db.settings, async () => {
    await db.settings.put({ key: "app", value: settingsSchema.parse({ ...(await getSettings(db)), ...patch }) });
  });
}

/** Setzt die Grenze, bis zu der Wörter als bekannt angenommen werden. Wörter mit Karte bleiben unberührt. */
export async function setKnownRank(db: AppDb, rank: number) {
  await db.transaction("rw", db.words, db.settings, async () => {
    await db.words.where("source").equals("kurs").modify((w) => {
      if (w.status !== "lernend") w.status = w.rank <= rank ? "angenommen" : "neu";
    });
    await saveSettings(db, { knownRank: rank });
  });
}

export async function knownLemmas(db: AppDb): Promise<Set<string>> {
  const [assumed, cards] = await Promise.all([db.words.where("status").equals("angenommen").toArray(), db.cards.toArray()]);
  const words = await db.words.bulkGet(cards.filter(isKnown).map((c) => c.id));
  return new Set([...assumed, ...words.filter((w) => w !== undefined)].map((w) => w.lemma));
}

/** Speichert Antwort und neuen Kartenzustand gemeinsam oder gar nicht. */
export async function answerCard(
  db: AppDb,
  o: { word: Word; rating: number; retention: number; now: number; review: Pick<Review, "sentenceId" | "input" | "expected" | "outcome" | "durationMs"> },
) {
  return db.transaction("rw", db.cards, db.reviews, db.words, async () => {
    const before = (await db.cards.get(o.word.id)) ?? newCard(o.word.id, o.now);
    const after = rate(before, o.rating, o.now, o.retention);
    await db.cards.put(after);
    await db.reviews.add({
      ...o.review, cardId: o.word.id, rating: o.rating, stateBefore: before.state, at: o.now,
      elapsedDays: before.last_review === null ? 0 : (o.now - before.last_review) / DAY,
    });
    await db.words.update(o.word.id, { status: "lernend" });
    return after;
  });
}

/** Wählt den Satz, der für dieses Wort am längsten nicht mehr dran war. */
export async function pickSentence(db: AppDb, word: Word): Promise<{ sentence: Sentence; form: string } | null> {
  const seen = new Map<string, number>();
  for (const r of await db.reviews.where("cardId").equals(word.id).toArray()) seen.set(r.sentenceId, Math.max(seen.get(r.sentenceId) ?? 0, r.at));
  const order = [...word.sentences].sort((a, b) => (seen.get(a[0]) ?? 0) - (seen.get(b[0]) ?? 0));
  for (const [id, form] of order) {
    const sentence = await db.sentences.get(id);
    if (sentence) return { sentence, form };
  }
  return null;
}

export async function dayStats(db: AppDb, now: number) {
  const start = dayStart(now);
  const [due, introducedToday, settings, recent] = await Promise.all([
    // Karten, die im Lauf des Lerntags fällig werden, gehören zu heute.
    db.cards.where("due").below(start + DAY).toArray(),
    db.cards.where("createdAt").aboveOrEqual(start).count(),
    getSettings(db),
    db.reviews.orderBy("id").reverse().limit(200).toArray(),
  ]);
  const plan = planCards({
    due: due.length, minutes: settings.minutes, seconds: secondsPerReview(recent.map((r) => r.durationMs)),
    newPerDay: settings.newPerDay, introducedToday,
  });
  return { due, plan, settings };
}

export async function nextNewWords(db: AppDb, n: number): Promise<Word[]> {
  if (n <= 0) return [];
  return db.words.orderBy("rank").filter((w) => w.status === "neu" && w.sentences.length > 0).limit(n).toArray();
}

export const openSession = async (db: AppDb, now: number): Promise<Session | null> =>
  (await db.sessions.where("day").equals(dayKey(now)).toArray()).find((s) => s.finishedAt === null) ?? null;

export async function startSession(db: AppDb, now: number, can: { hasText: boolean; hasTask: boolean }, random = Math.random): Promise<Session> {
  return db.transaction("rw", [db.sessions, db.cards, db.words, db.settings, db.reviews, db.errors], async () => {
    const open = await openSession(db, now);
    if (open) return open;
    const { due, plan } = await dayStats(db, now);
    const fresh = await nextNewWords(db, plan.fresh);
    // Zwei angenommene Wörter pro Session prüfen. So korrigiert sich ein zu hoher Einstufungstest selbst.
    const assumed = plan.fresh > 0 ? await db.words.where("status").equals("angenommen").filter((w) => w.sentences.length > 0 && w.rank > 30).toArray() : [];
    const probes = shuffle(assumed, random).slice(0, 2);
    const queue = buildQueue({ due, reviews: plan.reviews, fresh: fresh.map((w) => w.id), probes: probes.map((w) => w.id), now, random });
    const errorsDue = await db.errors.where("due").belowOrEqual(now).filter((e) => !e.resolved).count();
    const session: Session = {
      id: crypto.randomUUID(), day: dayKey(now), startedAt: now, finishedAt: null, step: 0, queue, position: 0,
      steps: buildSteps({ cards: queue.length, errorsDue, ...can }), answered: 0, correct: 0, introduced: 0,
    };
    await db.sessions.add(session);
    return session;
  });
}

export async function advanceCard(db: AppDb, id: string, o: { item: QueueItem; rating: number | null; again: boolean }) {
  await db.sessions.where("id").equals(id).modify((s) => {
    if (o.again) s.queue = requeue(s.queue, s.position, o.item.wordId, o.rating === null || o.rating === 1);
    s.position += 1;
    if (o.rating !== null) s.answered += 1;
    if (o.rating !== null && o.rating > 1) s.correct += 1;
    if (o.item.kind === "neu") s.introduced += 1;
  });
}
export async function nextStep(db: AppDb, id: string, now: number) {
  await db.sessions.where("id").equals(id).modify((s) => {
    s.step += 1;
    if (s.step >= s.steps.length) s.finishedAt = now;
  });
}
export const needsMore = (state: number) => state === State.Learning || state === State.Relearning;

export async function addError(db: AppDb, e: Pick<LearnerError, "type" | "wrong" | "right" | "explanation" | "origin">, now: number) {
  if (!e.wrong.trim() || e.wrong.trim() === e.right.trim()) return;
  const same = await db.errors.filter((x) => x.right === e.right && !x.resolved).first();
  if (same) await db.errors.update(same.id, { wrong: e.wrong, streak: 0, due: now + DAY });
  else await db.errors.add({ ...e, at: now, due: now + DAY, streak: 0, resolved: false });
}

/** Wort aus dem Reader als Karte vormerken. Rang 0 sorgt dafür, dass es als Nächstes neu eingeführt wird. */
export async function saveReaderWord(
  db: AppDb,
  o: { lemma: string; form: string; de: string[]; entry: Entry | null; sentence: string; sentenceDe: string | null },
): Promise<"neu" | "vorhanden"> {
  return db.transaction("rw", db.words, db.sentences, db.cards, async () => {
    const id = wordId(o.lemma);
    const old = await db.words.get(id);
    if (old && (await db.cards.get(id))) return "vorhanden";
    const sid = `r-${crypto.randomUUID()}`;
    await db.sentences.add({ id: sid, sv: o.sentence, de: o.sentenceDe, source: "reader" });
    await db.words.put({
      id, lemma: o.lemma, pos: old?.pos ?? o.entry?.pos ?? "", article: old?.article ?? o.entry?.article ?? null,
      forms: old?.forms ?? o.entry?.forms ?? [], de: o.de, alt: old?.alt ?? [], rank: 0, status: "neu", source: "reader",
      sentences: [[sid, o.form], ...(old?.sentences ?? [])],
    });
    return "neu";
  });
}
export const lemmaLookup = (d: Dictionary) => (form: string) => {
  const e = d.lookup(form);
  return e ? { lemma: e.lemma, de: e.de } : null;
};
