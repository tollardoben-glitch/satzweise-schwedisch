import { diffWords } from "@/core/compare";
/** Unterschiede sind durch Zeichen und Text erkennbar, nicht nur durch Farbe. */
export function Diff({ got, want }: { got: string; want: string }) {
  return (
    <div className="space-y-2">
      <p lang="sv" className="satz">{want}</p>
      <p className="text-lg"><span className="text-muted">Vergleich: </span><span lang="sv">{diffWords(got, want).map((p, i) => (
        <span key={i}>{p.kind === "gleich" ? p.text : p.kind === "fehlt" ? <ins className="marker font-bold no-underline"><span className="sr-only">fehlt: </span>{p.text}</ins> : <del className="text-bad"><span className="sr-only">zu viel: </span>{p.text}</del>} </span>
      ))}</span></p>
    </div>
  );
}
