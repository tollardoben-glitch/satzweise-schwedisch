"use client";
import { useRef, useState } from "react";
import { sameSentence } from "@/core/compare";
import { practiseError } from "@/core/errors";
import type { LearnerError } from "@/core/types";
import { db } from "@/db/db";
import { Diff } from "./diff";
import { Button, SwedishKeys } from "./ui";

/** Den eigenen fehlerhaften Satz selbst verbessern, statt die Korrektur nur zu lesen. */
export function ErrorDrill({ errors, onDone }: { errors: LearnerError[]; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [text, setText] = useState(errors[0]?.wrong ?? "");
  const [checked, setChecked] = useState<boolean | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const e = errors[i];
  if (!e) return null;
  const check = async () => {
    const ok = sameSentence(text, e.right);
    setChecked(ok);
    // Neue KI-Übungen haben keine ID und werden nicht im Profil geführt.
    if (e.id !== undefined) await db.errors.put(practiseError(e, ok, Date.now()));
  };
  const next = () => {
    if (i + 1 >= errors.length) return onDone();
    setI(i + 1); setText(errors[i + 1].wrong); setChecked(null);
    requestAnimationFrame(() => field.current?.focus());
  };
  return (
    <section className="space-y-5">
      <h1>Verbessere den Satz</h1>
      <p className="text-muted">{e.type}, Satz {i + 1} von {errors.length}</p>
      {checked === null ? (
        <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); void check(); }}>
          <textarea ref={field} lang="sv" rows={3} aria-label="Satz verbessern" className="text-xl" value={text} onChange={(ev) => setText(ev.target.value)} spellCheck={false} autoCapitalize="none" />
          <SwedishKeys target={field} value={text} onChange={setText} />
          <Button type="submit" look="primary" className="w-full">Prüfen</Button>
        </form>
      ) : (
        <>
          <p role="status" className={`font-bold ${checked ? "text-good" : "text-bad"}`}>{checked ? "Richtig verbessert." : "Noch nicht ganz."}</p>
          {checked ? <p lang="sv" className="satz">{e.right}</p> : <Diff got={text} want={e.right} />}
          <p>{e.explanation}</p>
          <Button look="primary" autoFocus className="w-full" onClick={next}>Weiter</Button>
        </>
      )}
    </section>
  );
}
