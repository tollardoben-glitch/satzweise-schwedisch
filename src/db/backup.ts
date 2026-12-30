import { z } from "zod";
import { cardSchema, conversationSchema, errorSchema, placementSchema, readSchema, reviewSchema, sentenceSchema, sessionSchema, settingsSchema, usageSchema, userTextSchema, wordSchema } from "@/core/types";
import type { AppDb } from "./db";
import { getSettings } from "./repo";

const FORMAT = "satzweise-sv";
export const backupSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  exportedAt: z.string(),
  settings: settingsSchema,
  /** Nur veränderte Kurswörter als Status, eigene Wörter vollständig. Der Kurs selbst gehört zur App. */
  wordStatus: z.array(z.object({ id: z.string(), status: z.enum(["neu", "angenommen", "lernend"]) })),
  ownWords: z.array(wordSchema),
  ownSentences: z.array(sentenceSchema),
  cards: z.array(cardSchema),
  reviews: z.array(reviewSchema),
  sessions: z.array(sessionSchema),
  texts: z.array(userTextSchema),
  reads: z.array(readSchema),
  conversations: z.array(conversationSchema),
  errors: z.array(errorSchema),
  placements: z.array(placementSchema),
  usage: z.array(usageSchema),
});
export type Backup = z.infer<typeof backupSchema>;

export async function exportBackup(db: AppDb): Promise<Backup> {
  return db.transaction("r", db.tables, async () => ({
    format: FORMAT, version: 1, exportedAt: new Date().toISOString(), settings: await getSettings(db),
    wordStatus: (await db.words.where("source").equals("kurs").toArray()).filter((w) => w.status !== "neu").map(({ id, status }) => ({ id, status })),
    ownWords: await db.words.where("source").equals("reader").toArray(),
    ownSentences: await db.sentences.where("source").equals("reader").toArray(),
    cards: await db.cards.toArray(), reviews: await db.reviews.toArray(), sessions: await db.sessions.toArray(),
    texts: await db.texts.toArray(), reads: await db.reads.toArray(), conversations: await db.conversations.toArray(),
    errors: await db.errors.toArray(), placements: await db.placements.toArray(), usage: await db.usage.toArray(),
  }));
}

export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Die Datei ist kein gültiges JSON.");
  }
  const r = backupSchema.safeParse(raw);
  if (!r.success) throw new Error(`Das ist keine gültige Sicherung (${r.error.issues[0].path.join(".") || "Format"}).`);
  return r.data;
}

/** Ersetzt den kompletten Lernstand. Schlägt etwas fehl, bleibt der bisherige Stand unverändert. */
export async function importBackup(db: AppDb, b: Backup) {
  await db.transaction("rw", db.tables, async () => {
    for (const t of [db.cards, db.reviews, db.sessions, db.texts, db.reads, db.conversations, db.errors, db.placements, db.usage]) await t.clear();
    await db.sentences.where("source").equals("reader").delete();
    const status = new Map(b.wordStatus.map((w) => [w.id, w.status]));
    // Vom Reader übernommene Kurswörter: Ohne sie in der Sicherung kommt beim nächsten Start das Original zurück.
    const own = new Set(b.ownWords.map((w) => w.id));
    const orphaned = (await db.words.where("source").equals("reader").toArray()).filter((w) => !own.has(w.id));
    await db.words.bulkDelete(orphaned.map((w) => w.id));
    if (orphaned.length) await db.settings.delete("contentVersion");
    await db.words.where("source").equals("kurs").modify((w) => {
      w.status = status.get(w.id) ?? "neu";
    });
    await db.words.bulkPut(b.ownWords);
    await db.sentences.bulkPut(b.ownSentences);
    await db.cards.bulkPut(b.cards);
    await db.reviews.bulkPut(b.reviews);
    await db.sessions.bulkPut(b.sessions);
    await db.texts.bulkPut(b.texts);
    await db.reads.bulkPut(b.reads);
    await db.conversations.bulkPut(b.conversations);
    await db.errors.bulkPut(b.errors);
    await db.placements.bulkPut(b.placements);
    await db.usage.bulkPut(b.usage);
    await db.settings.put({ key: "app", value: b.settings });
  });
}
