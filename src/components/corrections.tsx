"use client";
import type { Correction } from "@/ai/tasks";
export function Corrections({ items }: { items: Correction[] }) {
  if (!items.length) return <p>Keine Fehler gefunden.</p>;
  return (
    <ol className="space-y-4">{items.map((c, i) => (
      <li key={i} className="border-l-4 border-accent pl-4">
        <p className="text-sm text-muted">{c.type}</p>
        <p lang="sv"><del className="text-bad"><span className="sr-only">falsch: </span>{c.wrong}</del></p>
        <p lang="sv" className="font-bold">{c.right}</p>
        <p>{c.explanation}</p>
      </li>
    ))}</ol>
  );
}
