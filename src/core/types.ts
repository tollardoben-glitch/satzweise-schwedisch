import { z } from "zod";

/** Zod-Schemas sind die einzige Quelle für Datentypen. Der Import prüft gegen dieselben Schemas. */
export const wordSchema = z.object({
  id: z.string(),
  lemma: z.string(),
  pos: z.string(),
  article: z.string().nullable(),
  forms: z.array(z.string()),
  de: z.array(z.string()),
  alt: z.array(z.string()),
  rank: z.number(),
  status: z.enum(["neu", "angenommen", "lernend"]),
  source: z.enum(["kurs", "reader"]),
  /** Paare aus Satz-ID und der Form, die in diesem Satz als Lücke dient. */
  sentences: z.array(z.tuple([z.string(), z.string()])),
});
export type Word = z.infer<typeof wordSchema>;

export const sentenceSchema = z.object({
  id: z.string(),
  sv: z.string(),
  de: z.string().nullable(),
  source: z.enum(["kurs", "reader"]),
});
export type Sentence = z.infer<typeof sentenceSchema>;

export const cardSchema = z.object({
  id: z.string(),
  due: z.number(),
  stability: z.number(),
  difficulty: z.number(),
  elapsed_days: z.number(),
  scheduled_days: z.number(),
  learning_steps: z.number(),
  reps: z.number(),
  lapses: z.number(),
  state: z.number().int().min(0).max(3),
  last_review: z.number().nullable(),
  lastRating: z.number().nullable(),
  createdAt: z.number(),
});
export type Card = z.infer<typeof cardSchema>;

export const reviewSchema = z.object({
  id: z.number().optional(),
  cardId: z.string(),
  sentenceId: z.string(),
  input: z.string(),
  expected: z.string(),
  outcome: z.string(),
  rating: z.number().int().min(1).max(4),
  stateBefore: z.number(),
  /** Tage seit der letzten Wiederholung, Grundlage der gemessenen Behaltensquote. */
  elapsedDays: z.number(),
  durationMs: z.number(),
  at: z.number(),
});
export type Review = z.infer<typeof reviewSchema>;

export const queueItemSchema = z.object({ wordId: z.string(), kind: z.enum(["neu", "wiederholung", "stichprobe"]) });
export type QueueItem = z.infer<typeof queueItemSchema>;
export const stepSchema = z.enum(["karten", "fehler", "text", "aufgabe"]);
export type Step = z.infer<typeof stepSchema>;
export const sessionSchema = z.object({
  id: z.string(),
  day: z.string(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  steps: z.array(stepSchema),
  step: z.number(),
  queue: z.array(queueItemSchema),
  position: z.number(),
  answered: z.number(),
  correct: z.number(),
  introduced: z.number(),
});
export type Session = z.infer<typeof sessionSchema>;

export const errorTypes = ["Grammatik", "Wortwahl", "Satzbau"] as const;
export const errorSchema = z.object({
  id: z.number().optional(),
  type: z.enum(errorTypes),
  wrong: z.string(),
  right: z.string(),
  explanation: z.string(),
  origin: z.enum(["karte", "übersetzung", "diktat", "schreiben", "gespräch"]),
  at: z.number(),
  due: z.number(),
  streak: z.number(),
  resolved: z.boolean(),
});
export type LearnerError = z.infer<typeof errorSchema>;
export type ErrorType = LearnerError["type"];

export const userTextSchema = z.object({ id: z.string(), title: z.string(), body: z.string(), at: z.number() });
export type UserText = z.infer<typeof userTextSchema>;
export const readSchema = z.object({ textId: z.string(), at: z.number(), coverage: z.number() });
export const conversationSchema = z.object({
  id: z.number().optional(),
  scenario: z.string(),
  at: z.number(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string() })),
  finished: z.boolean(),
});
export type Conversation = z.infer<typeof conversationSchema>;
export const placementSchema = z.object({
  id: z.number().optional(),
  at: z.number(),
  answers: z.array(z.object({ rank: z.number(), correct: z.boolean() })),
  estimate: z.number(),
  low: z.number(),
  high: z.number(),
});
export type Placement = z.infer<typeof placementSchema>;
export const usageSchema = z.object({
  id: z.number().optional(),
  at: z.number(),
  sessionId: z.string().nullable(),
  task: z.string(),
  model: z.string(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  usd: z.number().nullable(),
});
export type Usage = z.infer<typeof usageSchema>;

export const settingsSchema = z.object({
  minutes: z.number().min(5).max(90),
  newPerDay: z.number().min(0).max(30),
  retention: z.number().min(0.8).max(0.95),
  /** null, solange weder Test noch manuelle Wahl erfolgt ist. */
  knownRank: z.number().nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings: Settings = { minutes: 20, newPerDay: 8, retention: 0.9, knownRank: null };

export type CourseText = { id: string; title: string; level: number; body: string; q: string; a: string; de: string };
