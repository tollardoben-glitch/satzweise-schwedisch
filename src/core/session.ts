import { retrievability } from "./scheduler";
import type { Card, QueueItem, Step } from "./types";

const DEFAULT_SECONDS = 10;
/** Ein neues Wort kostet am ersten Tag etwa so viel Zeit wie vier Wiederholungen. */
const NEW_COST = 4;
/** Anteil der Tageszeit für Karten, der Rest gehört Text und eigener Produktion. */
const CARD_SHARE = 0.6;

export function secondsPerReview(durationsMs: number[]): number {
  if (durationsMs.length < 20) return DEFAULT_SECONDS;
  const s = durationsMs.map((d) => Math.min(d, 60_000)).sort((a, b) => a - b);
  return Math.min(25, Math.max(5, s[Math.floor(s.length / 2)] / 1000 + 2));
}

export function planCards(o: { due: number; minutes: number; seconds: number; newPerDay: number; introducedToday: number }) {
  const capacity = Math.max(5, Math.floor((o.minutes * 60 * CARD_SHARE) / o.seconds));
  const reviews = Math.min(o.due, capacity);
  const room = Math.floor((capacity - o.due) / NEW_COST);
  return { capacity, reviews, fresh: Math.max(0, Math.min(room, o.newPerDay - o.introducedToday)) };
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Die am stärksten gefährdeten Karten zuerst auswählen, danach mischen und neue Wörter gleichmässig verteilen. */
export function buildQueue(o: { due: Card[]; reviews: number; fresh: string[]; probes: string[]; now: number; random: () => number }): QueueItem[] {
  const picked = [...o.due].sort((a, b) => retrievability(a, o.now) - retrievability(b, o.now)).slice(0, o.reviews);
  const rest: QueueItem[] = shuffle(
    [...picked.map((c) => ({ wordId: c.id, kind: "wiederholung" as const })), ...o.probes.map((wordId) => ({ wordId, kind: "stichprobe" as const }))],
    o.random,
  );
  const out: QueueItem[] = [];
  const gap = o.fresh.length ? rest.length / o.fresh.length : 0;
  o.fresh.forEach((wordId, i) => {
    out.push(...rest.slice(Math.floor(i * gap), Math.floor((i + 1) * gap)));
    out.push({ wordId, kind: "neu" });
  });
  return o.fresh.length ? out : rest;
}

/** Noch nicht gefestigte Karten kommen in derselben Session wieder, mit Abstand zum letzten Versuch. */
export function requeue(queue: QueueItem[], position: number, wordId: string, again: boolean): QueueItem[] {
  const at = Math.min(queue.length, position + 1 + (again ? 3 : 7));
  return [...queue.slice(0, at), { wordId, kind: "wiederholung" }, ...queue.slice(at)];
}

export function buildSteps(o: { cards: number; errorsDue: number; hasText: boolean; hasTask: boolean }): Step[] {
  const steps: Step[] = [];
  if (o.cards > 0) steps.push("karten");
  if (o.errorsDue > 0) steps.push("fehler");
  if (o.hasText) steps.push("text");
  if (o.hasTask) steps.push("aufgabe");
  return steps;
}

export type Task = "uebersetzen" | "diktat" | "nachsprechen" | "frei";
/** Übungstypen wechseln von Session zu Session, je nachdem was Gerät und Server können. */
export function pickTask(sessionNumber: number, can: { listen: boolean; ai: boolean }): Task {
  const options: Task[] = ["uebersetzen"];
  if (can.listen) options.push("nachsprechen");
  if (can.ai) options.push("frei");
  if (can.listen) options.push("diktat");
  return options[sessionNumber % options.length];
}
