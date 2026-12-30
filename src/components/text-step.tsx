"use client";
import { useEffect, useState } from "react";
import { ai } from "@/ai/client";
import type { TaskOutput } from "@/ai/tasks";
import { isReadable, pickText } from "@/core/coverage";
import type { Dictionary } from "@/core/dictionary";
import { shuffle } from "@/core/session";
import type { CourseText, Sentence } from "@/core/types";
import { loadTexts } from "@/db/content";
import { db } from "@/db/db";
import { addError, knownLemmas } from "@/db/repo";
import { Corrections } from "./corrections";
import { levelText, useAi } from "./hooks";
import { Reader } from "./reader";
import { Button, Loading, message, Notice, Speak } from "./ui";

type Input = { kind: "text"; text: CourseText; ratio: number; unknown: string[] } | { kind: "saetze"; items: Sentence[] } | { kind: "nichts" };

export async function readableSentences(dictionary: Dictionary, n: number): Promise<Sentence[]> {
  const known = await knownLemmas(db);
  const all = await db.sentences.filter((s) => s.de !== null && isReadable(s.sv, known, dictionary.lemma)).toArray();
  return shuffle(all, Math.random).slice(0, n);
}
/** Passender Text, sonst einzelne vollständig verständliche Sätze. Lieber wenig als unverständlich. */
export async function chooseInput(dictionary: Dictionary): Promise<Input> {
  const [texts, known, reads] = await Promise.all([loadTexts(), knownLemmas(db), db.reads.toArray()]);
  const pick = pickText(texts, known, dictionary.lemma, new Map(reads.map((r) => [r.textId, r.at])));
  if (pick) return { kind: "text", text: pick.text, ratio: pick.ratio, unknown: pick.unknown };
  const items = await readableSentences(dictionary, 6);
  return items.length >= 3 ? { kind: "saetze", items } : { kind: "nichts" };
}

export function TextStep({ dictionary, sessionId, onDone }: { dictionary: Dictionary; sessionId: string; onDone: () => void }) {
  const [input, setInput] = useState<Input | null>(null);
  useEffect(() => { let live = true; void chooseInput(dictionary).then((i) => live && setInput(i)); return () => { live = false; }; }, [dictionary]);
  if (!input) return <Loading />;
  if (input.kind === "text") return <TextTask {...input} dictionary={dictionary} sessionId={sessionId} onDone={onDone} />;
  return (
    <section className="space-y-6">
      <h1>{input.kind === "saetze" ? "Hören und verstehen" : "Lesen"}</h1>
      {input.kind === "saetze" ? <SentenceList items={input.items} /> : <p>Für Lesetexte kennst du noch zu wenige Wörter. Das ändert sich mit den nächsten Sessions.</p>}
      <Button look="primary" className="w-full" onClick={onDone}>Weiter</Button>
    </section>
  );
}
function SentenceList({ items }: { items: Sentence[] }) {
  return (
    <>
      <p className="text-muted">Alle Wörter kennst du schon. Überlege die Bedeutung, dann klapp die Übersetzung auf.</p>
      <ul className="space-y-5">{items.map((s) => <li key={s.id} className="border-b border-line pb-4"><p lang="sv" className="text-xl">{s.sv}</p><div className="mt-2 flex items-center justify-between gap-3"><details><summary className="py-2 text-accent">Übersetzung</summary>{s.de}</details><Speak text={s.sv} /></div></li>)}</ul>
    </>
  );
}

export function TextTask({ text, ratio, unknown, dictionary, sessionId, onDone }: { text: CourseText; ratio: number; unknown: string[]; dictionary: Dictionary; sessionId: string | null; onDone: () => void }) {
  const status = useAi();
  const [asked, setAsked] = useState(false);
  const [answer, setAnswer] = useState("");
  const [shown, setShown] = useState(false);
  const [check, setCheck] = useState<TaskOutput<"correct"> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const finish = async () => { await db.reads.put({ textId: text.id, at: Date.now(), coverage: ratio }); onDone(); };
  const correct = async () => {
    setBusy(true); setError("");
    try {
      const r = await ai(db, "correct", { level: await levelText(), assignment: `Beantworte die Frage zum Text: ${text.q}`, text: answer }, sessionId);
      for (const c of r.corrections) await addError(db, { ...c, origin: "schreiben" }, Date.now());
      setCheck(r);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-6">
      <div><h1 lang="sv">{text.title}</h1><p className="mt-1 text-muted">{Math.round(ratio * 100)} % der Wörter kennst du. Tippe auf ein Wort, um es nachzuschlagen.</p></div>
      <div className="flex flex-wrap gap-2"><Speak text={text.body} label="Text anhören" /><Speak text={text.body} slow label="Langsam" /></div>
      <Reader body={text.body} dictionary={dictionary} unknown={unknown} sessionId={sessionId} />
      {!asked ? <Button look="primary" className="w-full" onClick={() => setAsked(true)}>Ich habe den Text gelesen</Button> : (
        <div className="space-y-4 border-t border-line pt-5">
          <label className="block font-bold"><span lang="sv">{text.q}</span><textarea lang="sv" rows={2} className="mt-2 font-normal" placeholder="Antworte auf Schwedisch" value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
          {shown ? (
            <>
              <div role="status"><p className="text-muted">Mögliche Antwort</p><p lang="sv" className="text-lg font-bold">{text.a}</p><p className="mt-3 text-muted">Darum geht es</p><p>{text.de}</p></div>
              {check && <Corrections items={check.corrections} />}
              {error && <Notice tone="bad">{error}</Notice>}
              {status === "bereit" && answer.trim() && !check && <Button disabled={busy} onClick={() => void correct()}>{busy ? "Wird geprüft …" : "Antwort korrigieren lassen"}</Button>}
              <Button look="primary" className="w-full" onClick={() => void finish()}>Weiter</Button>
            </>
          ) : <Button look="primary" className="w-full" onClick={() => setShown(true)}>Vergleichen</Button>}
        </div>
      )}
    </section>
  );
}
