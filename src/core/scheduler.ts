import { createEmptyCard, fsrs, generatorParameters, type Card as FsrsCard, type Grade } from "ts-fsrs";
import type { Card } from "./types";

export const Again = 1, Hard = 2, Good = 3, Easy = 4;
export const State = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const;
/** Ab dieser Stabilität (Tage bis die Abrufwahrscheinlichkeit auf 90 % fällt) gilt ein Wort als sicher. */
export const MASTERED_DAYS = 21;

const toFsrs = (c: Card): FsrsCard => ({
  due: new Date(c.due), stability: c.stability, difficulty: c.difficulty, elapsed_days: c.elapsed_days,
  scheduled_days: c.scheduled_days, learning_steps: c.learning_steps, reps: c.reps, lapses: c.lapses, state: c.state,
  last_review: c.last_review === null ? undefined : new Date(c.last_review),
});
const fromFsrs = (f: FsrsCard, id: string, createdAt: number, lastRating: number | null): Card => ({
  id, createdAt, lastRating, due: f.due.getTime(), stability: f.stability, difficulty: f.difficulty,
  elapsed_days: f.elapsed_days, scheduled_days: f.scheduled_days, learning_steps: f.learning_steps, reps: f.reps,
  lapses: f.lapses, state: f.state, last_review: f.last_review ? f.last_review.getTime() : null,
});
const scheduler = (retention: number) =>
  fsrs(generatorParameters({ request_retention: retention, enable_fuzz: true, enable_short_term: true, maximum_interval: 3650 }));

export const newCard = (id: string, now: number): Card => fromFsrs(createEmptyCard(new Date(now)), id, now, null);

export function rate(card: Card, rating: number, now: number, retention: number): Card {
  const { card: next } = scheduler(retention).next(toFsrs(card), new Date(now), rating as Grade);
  return fromFsrs(next, card.id, card.createdAt, rating);
}
export function retrievability(card: Card, now: number): number {
  return card.state === State.New ? 0 : scheduler(0.9).get_retrievability(toFsrs(card), new Date(now), false);
}
export const isMastered = (c: Card) => c.state === State.Review && c.stability >= MASTERED_DAYS && (c.lastRating ?? 0) > Again;
/** Bekannt genug, um in einem Text als bekanntes Wort zu zählen. */
export const isKnown = (c: Card) => c.state === State.Review;
