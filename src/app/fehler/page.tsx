"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { ai } from "@/ai/client";
import { ErrorDrill } from "@/components/error-drill";
import { levelText, useAi } from "@/components/hooks";
import { Button, Loading, message, Notice } from "@/components/ui";
import { topErrors } from "@/core/progress";
import { errorTypes, type ErrorType, type LearnerError } from "@/core/types";
import { db } from "@/db/db";

const ABOUT: Record<ErrorType, string> = { Grammatik: "Formen, Geschlecht, Zeiten", Wortwahl: "falsches oder unpassendes Wort", Satzbau: "Reihenfolge der Wörter" };
export default function Errors() {
  const status = useAi();
  const all = useLiveQuery(() => db.errors.orderBy("at").reverse().toArray(), []);
  const [drill, setDrill] = useState<LearnerError[] | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (!all) return <Loading />;
  if (drill) return <ErrorDrill errors={drill} onDone={() => setDrill(null)} />;
  const open = all.filter((e) => !e.resolved);
  const counts = new Map(topErrors(all).map((t) => [t.type, t]));
  const generate = async () => {
    setBusy(true); setError("");
    try {
      const r = await ai(db, "exercises", { level: await levelText(), errors: open.slice(0, 8).map(({ type, wrong, right }) => ({ type, wrong: wrong.slice(0, 300), right: right.slice(0, 300) })) });
      setDrill(r.items.map((i) => ({ type: i.type, wrong: i.wrong, right: i.right, explanation: `${i.german}. ${i.explanation}`, origin: "schreiben", at: 0, due: 0, streak: 0, resolved: false })));
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-8">
      <div><h1>Deine Fehler</h1><p className="mt-2 text-muted">Ein Fehler verschwindet, wenn du ihn dreimal mit Abstand richtig verbesserst.</p></div>
      {all.length === 0 ? <p>Noch keine Einträge. Sie entstehen aus falschen Wortformen, Übersetzungen, Diktaten, Texten und Gesprächen.</p> : (
        <>
          <dl>{errorTypes.map((t) => <div key={t} className="flex items-baseline justify-between border-b border-line py-3"><dt><strong>{t}</strong><span className="block text-sm text-muted">{ABOUT[t]}</span></dt><dd className="text-right tabular-nums">{counts.get(t)?.open ?? 0} offen<span className="block text-sm text-muted">{counts.get(t)?.total ?? 0} insgesamt</span></dd></div>)}</dl>
          {error && <Notice tone="bad">{error}</Notice>}
          {open.length > 0 && <div className="grid gap-3"><Button look="primary" onClick={() => setDrill(open.slice(0, 8))}>Eigene Sätze verbessern</Button>{status === "bereit" && <Button disabled={busy} onClick={() => void generate()}>{busy ? "Übungen entstehen …" : "Neue Übungen zu diesen Mustern"}</Button>}</div>}
          <ul className="space-y-4">{open.slice(0, 30).map((e) => <li key={e.id} className="border-l-4 border-line pl-4"><p lang="sv"><del className="text-bad"><span className="sr-only">falsch: </span>{e.wrong}</del></p><p lang="sv" className="font-bold">{e.right}</p><p className="text-sm text-muted">{e.type}. {e.explanation}</p></li>)}</ul>
        </>
      )}
    </section>
  );
}
