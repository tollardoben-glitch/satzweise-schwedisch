import { distance } from "./answer";

/**
 * Adaptiver Wortschatztest. Annahme: Je seltener ein Wort, desto unwahrscheinlicher ist es bekannt.
 * Gesucht ist der Rang, bei dem die Hälfte der Wörter bekannt ist, geschätzt über ein Gitter
 * möglicher Werte (Bayes), nach jeder Antwort neu.
 */
export type Answer = { rank: number; correct: boolean };
const SPREAD = 0.45, GUESS = 0.04, SLIP = 0.04;
export const MAX_ITEMS = 28, MAX_MS = 5 * 60_000;

const grid = (max: number) => Array.from({ length: 80 }, (_, i) => Math.log(5) + (i / 79) * (Math.log(max * 1.3) - Math.log(5)));
const pKnown = (theta: number, rank: number) => GUESS + (1 - GUESS - SLIP) / (1 + Math.exp((Math.log(rank) - theta) / SPREAD));

export function estimate(answers: Answer[], maxRank: number) {
  const thetas = grid(maxRank);
  const logp = thetas.map((t) => answers.reduce((s, a) => s + Math.log(a.correct ? pKnown(t, a.rank) : 1 - pKnown(t, a.rank)), 0));
  const top = Math.max(...logp);
  const w = logp.map((l) => Math.exp(l - top));
  const sum = w.reduce((a, b) => a + b, 0);
  const mean = thetas.reduce((s, t, i) => s + (t * w[i]) / sum, 0);
  const sd = Math.sqrt(thetas.reduce((s, t, i) => s + ((t - mean) ** 2 * w[i]) / sum, 0));
  const quantile = (q: number) => {
    let c = 0;
    for (let i = 0; i < thetas.length; i++) if ((c += w[i] / sum) >= q) return Math.exp(thetas[i]);
    return Math.exp(thetas[thetas.length - 1]);
  };
  const cap = (x: number) => Math.min(maxRank, Math.round(x));
  return { estimate: cap(Math.exp(mean)), low: cap(quantile(0.1)), high: cap(quantile(0.9)), mean, sd };
}

export function isDone(answers: Answer[], elapsedMs: number, maxRank: number): boolean {
  if (answers.length >= MAX_ITEMS || elapsedMs >= MAX_MS) return true;
  // Wer bei den häufigsten Wörtern nichts kennt, soll nicht 28-mal scheitern.
  if (answers.length >= 6 && answers.every((a) => !a.correct)) return true;
  return answers.length >= 14 && estimate(answers, maxRank).sd < 0.25;
}

/** Nächstes Wort: möglichst nah am aktuellen Schätzwert, dort ist die Antwort am aussagekräftigsten. */
export function nextRank(answers: Answer[], candidates: number[], maxRank: number): number | null {
  const target = answers.length === 0 ? Math.log(150) : estimate(answers, maxRank).mean;
  const used = new Set(answers.map((a) => a.rank));
  let best: number | null = null, bestD = Infinity;
  for (const r of candidates) {
    if (used.has(r)) continue;
    const d = Math.abs(Math.log(r) - target);
    if (d < bestD) [best, bestD] = [r, d];
  }
  return best;
}

/** «problem» versteht man auch ohne Schwedisch. Solche Wörter würden das Ergebnis nach oben verzerren. */
export function isCognate(lemma: string, de: string[]): boolean {
  const fold = (s: string) => s.toLowerCase().replace(/^(der|die|das|sich) /, "").normalize("NFD").replace(/\p{M}/gu, "").replace(/c|ck/g, "k");
  return de.some((d) => distance(fold(lemma), fold(d)) <= Math.max(1, Math.floor(d.length * 0.34)));
}

/** Bewusst grob: Wortschatz allein ist kein CEFR-Niveau. */
export function levelRange(low: number, high: number): string {
  const level = (n: number) => (n < 150 ? "Anfang" : n < 700 ? "A1" : n < 1500 ? "A2" : n < 2700 ? "B1" : "B1 oder höher");
  const a = level(low), b = level(high);
  return a === b ? a : `${a} bis ${b}`;
}
