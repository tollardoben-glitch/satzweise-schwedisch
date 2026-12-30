import { Again, isMastered, State } from "./scheduler";
import { DAY } from "./time";
import type { Card, LearnerError, Review } from "./types";

/** Nur Abrufe nach mindestens einem Tag zählen. Wiederholungen in derselben Session würden die Quote schönen. */
export function trueRetention(reviews: Review[], since: number) {
  const r = reviews.filter((x) => x.at >= since && x.stateBefore === State.Review && x.elapsedDays >= 1);
  return { total: r.length, rate: r.length ? r.filter((x) => x.rating > Again).length / r.length : null };
}
export function summary(cards: Card[], now: number) {
  return {
    mastered: cards.filter(isMastered).length,
    learning: cards.filter((c) => c.reps > 0 && !isMastered(c)).length,
    dueTomorrow: cards.filter((c) => c.due < now + DAY).length,
  };
}
export function topErrors(errors: LearnerError[]) {
  const n = new Map<string, { total: number; open: number }>();
  for (const e of errors) {
    const x = n.get(e.type) ?? { total: 0, open: 0 };
    n.set(e.type, { total: x.total + 1, open: x.open + (e.resolved ? 0 : 1) });
  }
  return [...n].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.open - a.open || b.total - a.total);
}
