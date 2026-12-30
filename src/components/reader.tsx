"use client";
import { useState } from "react";
import { ai } from "@/ai/client";
import type { TaskOutput } from "@/ai/tasks";
import type { Dictionary } from "@/core/dictionary";
import { sentences, tokenize } from "@/core/tokens";
import { wordId } from "@/db/content";
import { db } from "@/db/db";
import { saveReaderWord } from "@/db/repo";
import { useAi } from "./hooks";
import { Button, message, Speak } from "./ui";

type Selection = { word: string; sentence: string };
export function Reader({ body, dictionary, unknown, sessionId = null }: { body: string; dictionary: Dictionary; unknown?: string[]; sessionId?: string | null }) {
  const [selected, setSelected] = useState<Selection | null>(null);
  // Einzelne Lücken hervorheben. Bei sehr vielen wäre alles unterstrichen und nichts hervorgehoben.
  const mark = new Set(unknown && unknown.length <= 15 ? unknown : []);
  return (
    <>
      <div lang="sv" className="space-y-4 text-[1.2rem] leading-[1.8]">
        {body.split(/\n+/).filter((p) => p.trim()).map((p, i) => (
          <p key={i}>{sentences(p).map((s, j) => (
            <span key={j}>{tokenize(s).map((t, k) => t.word ? (
              <button key={k} type="button" onClick={() => setSelected({ word: t.text, sentence: s })} aria-pressed={selected?.word === t.text && selected.sentence === s}
                className={`rounded-sm aria-pressed:bg-mark ${mark.has(dictionary.lemma(t.text) ?? t.text.toLowerCase()) ? "underline decoration-accent decoration-dotted decoration-2 underline-offset-4" : ""}`}>{t.text}</button>
            ) : t.text)}{" "}</span>
          ))}</p>
        ))}
      </div>
      {selected && <WordSheet key={`${selected.word}|${selected.sentence}`} {...selected} dictionary={dictionary} sessionId={sessionId} onClose={() => setSelected(null)} />}
    </>
  );
}

function WordSheet({ word, sentence, dictionary, sessionId, onClose }: Selection & { dictionary: Dictionary; sessionId: string | null; onClose: () => void }) {
  const status = useAi();
  const [gloss, setGloss] = useState<TaskOutput<"gloss"> | null>(null);
  const [own, setOwn] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const entry = dictionary.lookup(word);
  const parts = entry ? null : dictionary.compound(word);
  const meaning = gloss ? [gloss.german] : entry?.de ?? (own.trim() ? [own.trim()] : []);
  const lemma = entry?.lemma ?? gloss?.lemma ?? word.toLowerCase();

  const explain = async () => {
    setBusy(true); setNote("");
    try { setGloss(await ai(db, "gloss", { word, sentence }, sessionId)); } catch (e) { setNote(message(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    // Steht der Satz im Kurs, gibt es dafür schon eine geprüfte Übersetzung.
    const course = (await db.words.get(wordId(lemma)))?.sentences.map((s) => s[0]) ?? [];
    const same = (await db.sentences.bulkGet(course)).find((s) => s?.sv === sentence);
    const r = await saveReaderWord(db, { lemma, form: word, de: meaning, entry, sentence, sentenceDe: gloss?.sentenceGerman ?? same?.de ?? null });
    setNote(r === "neu" ? "Gespeichert. Das Wort kommt in der nächsten Session." : "Dieses Wort lernst du bereits.");
  };
  return (
    <aside aria-label={`Wort ${word}`} className="fixed inset-x-0 bottom-0 z-10 !m-0 max-h-[70dvh] overflow-y-auto border-t-2 border-accent bg-surface pb-[env(safe-area-inset-bottom)]" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="mx-auto max-w-2xl space-y-3 px-5 py-4" role="status">
        <div className="flex items-start justify-between gap-4">
          <h2 lang="sv" className="text-xl">{entry?.article ? `${entry.article} ` : ""}{lemma}</h2>
          <Button look="quiet" className="-mt-2" onClick={onClose}>Schliessen</Button>
        </div>
        {entry && entry.forms.length > 0 && <p lang="sv" className="text-muted">{entry.forms.join(", ")}</p>}
        {gloss ? <><p><strong>{gloss.german}</strong>{gloss.note && `. ${gloss.note}`}</p><p className="text-muted">{gloss.sentenceGerman}</p></>
          : entry ? <p>{entry.de.join(", ")}</p>
          : parts ? <p>Vermutlich zusammengesetzt: {parts.map((p) => `${p.lemma} (${p.de[0]})`).join(" + ")}</p>
          : <p>Nicht im Wörterbuch.</p>}
        {!entry && !gloss && <label className="block">Eigene Übersetzung<input value={own} onChange={(e) => setOwn(e.target.value)} /></label>}
        {note && <p className="font-bold">{note}</p>}
        <div className="flex flex-wrap gap-2">
          <Button look="primary" disabled={!meaning.length || busy} onClick={() => void save()}>Als Karte speichern</Button>
          {status === "bereit" && !gloss && <Button disabled={busy} onClick={() => void explain()}>{busy ? "Einen Moment …" : "Im Satz erklären"}</Button>}
          <Speak text={sentence} />
        </div>
      </div>
    </aside>
  );
}
