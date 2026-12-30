"use client";
import { useEffect, useRef, useState } from "react";
import { ai } from "@/ai/client";
import type { TaskOutput } from "@/ai/tasks";
import { classify, sameSentence } from "@/core/compare";
import type { Dictionary } from "@/core/dictionary";
import { pickTask, type Task } from "@/core/session";
import type { Sentence } from "@/core/types";
import { db } from "@/db/db";
import { addError } from "@/db/repo";
import { listener, speaker } from "@/speech";
import { Corrections } from "./corrections";
import { Diff } from "./diff";
import { levelText, useAi } from "./hooks";
import { readableSentences } from "./text-step";
import { Button, Loading, message, Notice, Speak, SwedishKeys, useVoice } from "./ui";

const TOPICS = ["Beschreibe, was du heute schon gemacht hast.", "Was isst und trinkst du an einem normalen Morgen?", "Beschreibe eine Person, die dir wichtig ist.", "Wie sieht dein Zimmer oder deine Wohnung aus?", "Was möchtest du am nächsten Wochenende machen und warum?", "Erzähle von einer Reise, die nicht nach Plan lief.", "Was gefällt dir an deiner Arbeit oder Ausbildung, was nicht?", "Schreibe einer Freundin, warum du heute Abend nicht kommen kannst.", "Wie ist das Wetter, und was machst du bei solchem Wetter gern?", "Was würdest du in deinem Wohnort ändern?"];
const TITLES: Record<Exclude<Task, "frei">, string> = { uebersetzen: "Sag es auf Schwedisch", diktat: "Schreib, was du hörst", nachsprechen: "Hören und nachsprechen" };

export function TaskStep({ dictionary, sessionId, onDone }: { dictionary: Dictionary; sessionId: string; onDone: () => void }) {
  const voice = useVoice(), status = useAi();
  const [setup, setSetup] = useState<{ task: Task; items: Sentence[]; n: number } | null>(null);
  useEffect(() => {
    if (voice === null || status === null) return;
    let live = true;
    void (async () => {
      const n = await db.sessions.where("day").above("").filter((s) => s.finishedAt !== null).count();
      const items = await readableSentences(dictionary, 4);
      if (live) setSetup((old) => old ?? { task: pickTask(n, { listen: voice, ai: status === "bereit" }), items, n });
    })();
    return () => { live = false; };
  }, [voice, status, dictionary]);
  if (!setup) return <Loading />;
  if (setup.task === "frei") return <FreeWriting topic={TOPICS[setup.n % TOPICS.length]} sessionId={sessionId} onDone={onDone} />;
  return <Production task={setup.task} items={setup.items} dictionary={dictionary} ai={status === "bereit"} sessionId={sessionId} onDone={onDone} />;
}

function Production({ task, items, dictionary, ai: hasAi, sessionId, onDone }: { task: Exclude<Task, "frei">; items: Sentence[]; dictionary: Dictionary; ai: boolean; sessionId: string; onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = items[i];
  useEffect(() => { if (!s) onDone(); }, [s, onDone]);
  if (!s) return <Loading />;
  return (
    <section className="space-y-6">
      <div><h1>{TITLES[task]}</h1><p className="mt-1 text-muted">Satz {i + 1} von {items.length}</p></div>
      <One key={s.id} task={task} s={s} dictionary={dictionary} hasAi={hasAi} sessionId={sessionId} onNext={() => setI(i + 1)} />
    </section>
  );
}
function One({ task, s, dictionary, hasAi, sessionId, onNext }: { task: Exclude<Task, "frei">; s: Sentence; dictionary: Dictionary; hasAi: boolean; sessionId: string; onNext: () => void }) {
  const [text, setText] = useState("");
  const [done, setDone] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [note, setNote] = useState("");
  const [check, setCheck] = useState<TaskOutput<"correct"> | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const canHear = listener.available();
  useEffect(() => { if (task !== "uebersetzen") void speaker.speak(s.sv); else field.current?.focus(); }, [task, s.sv]);
  const same = sameSentence(text, s.sv);
  const record = async () => {
    speaker.stop(); setHearing(true); setNote("");
    try { setText(await listener.listen()); } catch (e) { setNote(message(e)); } finally { setHearing(false); }
  };
  const next = async (accept: boolean) => {
    // Beim Sprechen kann auch die Erkennung falsch liegen. Daraus wird nie ein Fehlereintrag.
    if (!accept && !same && text.trim() && task !== "nachsprechen" && !check?.acceptable) {
      if (check?.corrections.length) for (const c of check.corrections) await addError(db, { ...c, origin: "übersetzung" }, Date.now());
      else await addError(db, { type: classify(text, s.sv, dictionary.lemma), wrong: text, right: s.sv, explanation: s.de ? `Gemeint war: ${s.de}` : "", origin: task === "diktat" ? "diktat" : "übersetzung" }, Date.now());
    }
    onNext();
  };
  const ask = async () => {
    setBusy(true); setNote("");
    try { setCheck(await ai(db, "correct", { level: await levelText(), assignment: `Übersetze ins Schwedische: ${s.de}. Musterlösung: ${s.sv}`, text }, sessionId)); } catch (e) { setNote(message(e)); } finally { setBusy(false); }
  };
  if (done) return (
    <div className="space-y-5">
      <p role="status" className={`font-bold ${same ? "text-good" : ""}`}>{same ? "Stimmt genau." : task === "uebersetzen" ? "So lautet die Musterlösung. Andere Lösungen können auch richtig sein." : "Vergleiche mit dem Original."}</p>
      {text.trim() && !same ? <Diff got={text} want={s.sv} /> : <p lang="sv" className="satz">{s.sv}</p>}
      {task !== "uebersetzen" && <p>{s.de}</p>}
      {check && (check.acceptable ? <Notice tone="good">Deine Version ist auch richtig.</Notice> : <Corrections items={check.corrections} />)}
      {note && <Notice tone="bad">{note}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button look="primary" autoFocus className="flex-1" onClick={() => void next(false)}>Weiter</Button>
        {task === "uebersetzen" && !same && text.trim() && !check && <Button onClick={() => void next(true)}>Meine Version stimmt auch</Button>}
        {task === "uebersetzen" && hasAi && !same && text.trim() && !check && <Button disabled={busy} onClick={() => void ask()}>{busy ? "Wird geprüft …" : "Prüfen lassen"}</Button>}
        <Speak text={s.sv} />
      </div>
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); speaker.stop(); setDone(true); }}>
      {task === "uebersetzen" ? <p className="satz">{s.de}</p> : <div className="flex gap-2"><Speak text={s.sv} label="Nochmals hören" /><Speak text={s.sv} slow label="Langsam" /></div>}
      {task === "nachsprechen" && !canHear ? <p>Sprich den Satz laut nach. Dieser Browser kann nicht mithören, vergleiche danach selbst.</p> : (
        <><textarea ref={field} lang="sv" rows={2} aria-label="Deine Antwort auf Schwedisch" className="text-xl" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="none" /><SwedishKeys target={field} value={text} onChange={setText} /></>
      )}
      {note && <p role="status">{note}</p>}
      {canHear && task !== "diktat" && <Button className="w-full" aria-pressed={hearing} onClick={() => (hearing ? listener.stop() : void record())}>{hearing ? "Ich höre zu. Antippen zum Beenden." : "Sprechen"}</Button>}
      <Button type="submit" look="primary" className="w-full" disabled={hearing}>{text.trim() || task === "nachsprechen" ? "Vergleichen" : "Lösung zeigen"}</Button>
    </form>
  );
}
function FreeWriting({ topic, sessionId, onDone }: { topic: string; sessionId: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<TaskOutput<"correct"> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const submit = async () => {
    setBusy(true); setError("");
    try {
      const r = await ai(db, "correct", { level: await levelText(), assignment: topic, text }, sessionId);
      for (const c of r.corrections) await addError(db, { ...c, origin: "schreiben" }, Date.now());
      setResult(r);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-5">
      <h1>{topic}</h1>
      <p className="text-muted">Drei bis fünf Sätze auf Schwedisch. Fehler sind erwünscht, daraus entstehen deine Übungen.</p>
      {result ? <><Corrections items={result.corrections} /><div><h2>Korrigierter Text</h2><p lang="sv" className="mt-2 whitespace-pre-line text-lg">{result.corrected}</p></div></> : (
        <><textarea ref={field} lang="sv" rows={7} aria-label="Dein Text" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} spellCheck={false} /><SwedishKeys target={field} value={text} onChange={setText} /></>
      )}
      {error && <Notice tone="bad">{error} Dein Text bleibt stehen, du kannst es nochmals versuchen oder weitergehen.</Notice>}
      {!result && <Button look="primary" className="w-full" disabled={busy || !text.trim()} onClick={() => void submit()}>{busy ? "Wird korrigiert …" : "Korrigieren"}</Button>}
      {(result || error) && <Button look={result ? "primary" : "plain"} className="w-full" onClick={onDone}>Weiter</Button>}
    </section>
  );
}
