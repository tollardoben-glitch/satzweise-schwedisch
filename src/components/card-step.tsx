"use client";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { checkAnswer, type Outcome, suggestRating } from "@/core/answer";
import type { Dictionary } from "@/core/dictionary";
import { Again, Easy, Good, Hard } from "@/core/scheduler";
import { shuffle } from "@/core/session";
import { cloze } from "@/core/tokens";
import type { QueueItem, Sentence, Session, Word } from "@/core/types";
import { db } from "@/db/db";
import { addError, advanceCard, answerCard, getSettings, lemmaLookup, needsMore, pickSentence } from "@/db/repo";
import { speaker } from "@/speech";
import { Button, Loading, Marked, Speak, SwedishKeys } from "./ui";

const POS: Record<string, string> = { noun: "Nomen", verb: "Verb", adj: "Adjektiv", adv: "Adverb", prep: "Präposition", conj: "Konjunktion", pron: "Pronomen", num: "Zahlwort", intj: "Ausruf", article: "Artikel" };
const RATINGS = [[Again, "Nochmals"], [Hard, "Schwer"], [Good, "Gut"], [Easy, "Leicht"]] as const;
const TEXT: Record<Outcome, string> = {
  richtig: "Richtig.", akzent: "Fast. Achte auf å, ä und ö.", tippfehler: "Richtig, mit Tippfehler.",
  form: "Richtiges Wort, falsche Form.", synonym: "Passt auch, gesucht war ein anderes Wort.", falsch: "Noch nicht.",
};
type Loaded = { item: QueueItem; word: Word; sentence: Sentence; form: string; options: string[] };

export function CardStep({ session, dictionary, onDone }: { session: Session; dictionary: Dictionary; onDone: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const item = session.queue[session.position];
  const done = !item;
  useEffect(() => { if (done) onDone(); }, [done, onDone]);
  useEffect(() => {
    if (!item) return;
    let live = true;
    void (async () => {
      const word = await db.words.get(item.wordId);
      const picked = word && (await pickSentence(db, word));
      if (!live) return;
      // Kann nach einem Import vorkommen, wenn ein Wort nicht mehr im Kurs ist.
      if (!word || !picked || !cloze(picked.sentence.sv, picked.form)) return void advanceCard(db, session.id, { item, rating: null, again: false });
      let options: string[] = [];
      if (item.kind === "neu") {
        const near = await db.words.where("rank").between(Math.max(1, word.rank - 150), word.rank + 150).filter((w) => w.pos === word.pos && !w.de.some((d) => word.de.includes(d) || word.alt.includes(d.toLowerCase()))).toArray();
        options = shuffle([word.de[0], ...[...new Set(shuffle(near, Math.random).map((w) => w.de[0]))].slice(0, 3)], Math.random);
      }
      if (live) setLoaded({ item, word, ...picked, options });
    })();
    return () => { live = false; };
  }, [item, session.id, session.position]);
  if (!item || loaded?.item !== item) return <Loading />;
  const key = `${session.id}-${session.position}`;
  return item.kind === "neu" ? <Intro key={key} {...loaded} session={session} /> : <Ask key={key} {...loaded} session={session} dictionary={dictionary} />;
}

function Facts({ word }: { word: Word }) {
  return (
    <dl className="space-y-1 border-t border-line pt-4">
      <div><dt className="sr-only">Grundform</dt><dd lang="sv" className="text-xl font-bold">{word.article ? `${word.article} ` : ""}{word.lemma}</dd></div>
      {word.forms.length > 0 && <div><dt className="sr-only">Formen</dt><dd lang="sv" className="text-muted">{word.forms.join(", ")}</dd></div>}
      <div><dt className="sr-only">Bedeutung</dt><dd>{word.de.join(", ")}</dd></div>
    </dl>
  );
}

/** Einzige Stelle mit Multiple Choice: die erste Begegnung mit einem Wort. */
function Intro({ word, sentence, form, options, item, session }: Loaded & { session: Session }) {
  const [choice, setChoice] = useState<string | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const pick = (o: string) => { setChoice(o); void speaker.speak(sentence.sv); requestAnimationFrame(() => next.current?.focus()); };
  return (
    <section className="space-y-6">
      <h1 className="text-base font-normal text-muted">Neues Wort. Was bedeutet es hier?</h1>
      <p className="satz"><Marked sentence={sentence.sv} form={form} /></p>
      {choice === null ? (
        <><div className="grid gap-3">{options.map((o) => <Button key={o} className="text-left" onClick={() => pick(o)}>{o}</Button>)}</div><Speak text={sentence.sv} /></>
      ) : (
        <>
          <p role="status" className={choice === word.de[0] ? "font-bold text-good" : "font-bold text-bad"}>{choice === word.de[0] ? "Richtig." : `Es heisst: ${word.de[0]}`}</p>
          {sentence.de && <p>{sentence.de}</p>}
          <Facts word={word} />
          <div className="flex gap-3">
            <Button ref={next} look="primary" className="flex-1" onClick={() => void advanceCard(db, session.id, { item, rating: null, again: true })}>Weiter</Button>
            <Speak text={sentence.sv} />
          </div>
        </>
      )}
    </section>
  );
}

function Ask({ word, sentence, form, item, session, dictionary }: Loaded & { session: Session; dictionary: Dictionary }) {
  const [input, setInput] = useState("");
  const [hinted, setHinted] = useState(false);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ outcome: Outcome; ms: number } | null>(null);
  const [rating, setRating] = useState<number>(Good);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const started = useRef(0);
  useEffect(() => { started.current = Date.now(); field.current?.focus(); }, []);
  const parts = cloze(sentence.sv, form)!;

  const finish = (outcome: Outcome) => {
    setResult({ outcome, ms: Date.now() - started.current });
    setRating(item.kind === "stichprobe" && outcome === "richtig" && !hinted ? Easy : suggestRating(outcome, hinted));
    void speaker.speak(sentence.sv);
    requestAnimationFrame(() => next.current?.focus());
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const outcome = checkAnswer(input, form, { lemma: word.lemma, translations: word.de, lookup: lemmaLookup(dictionary) });
    // Ein Synonym ist kein Gedächtnisfehler. Beim ersten Mal gibt es einen zweiten Versuch.
    if (outcome === "synonym" && !note) {
      setNote(`«${input.trim()}» passt auch. Gesucht ist ein anderes Wort mit «${form[0].toLowerCase()}».`);
      setInput("");
      return;
    }
    finish(outcome);
  };
  const save = async () => {
    if (!result || busy) return;
    setBusy(true);
    const now = Date.now();
    const card = await answerCard(db, { word, rating, now, retention: (await getSettings(db)).retention, review: { sentenceId: sentence.id, input, expected: form, outcome: result.outcome, durationMs: result.ms } });
    if (result.outcome === "form" && rating < Good) {
      await addError(db, { type: "Grammatik", wrong: parts.before + input.trim() + parts.after, right: sentence.sv, explanation: `Gesucht war «${form}», eine Form von «${word.lemma}»${word.forms.length ? ` (${word.forms.join(", ")})` : ""}.`, origin: "karte" }, now);
    }
    await advanceCard(db, session.id, { item, rating, again: needsMore(card.state) });
  };

  return (
    <section className="space-y-6">
      <h1 className="text-base font-normal text-muted">{sentence.de ?? "Ergänze das Wort."}</h1>
      {result ? (
        <>
          <p className="satz"><Marked sentence={sentence.sv} form={form} /></p>
          <div role="status">
            <p className={`font-bold ${result.outcome === "falsch" ? "text-bad" : "text-good"}`}>{TEXT[result.outcome]}</p>
            {result.outcome !== "richtig" && input.trim() && <p className="text-muted">Du: <span lang="sv">{input}</span></p>}
          </div>
          <Facts word={word} />
          <fieldset>
            <legend className="mb-2 text-sm text-muted">Wie gut sass es? Vorschlag aus deiner Antwort, du kannst ihn ändern.</legend>
            <div className="grid grid-cols-4 gap-1.5">
              {RATINGS.map(([value, label]) => (
                <label key={value} className="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-control bg-surface text-[0.9rem] has-checked:border-accent has-checked:bg-accent has-checked:font-bold has-checked:text-on-accent has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
                  <input type="radio" name="bewertung" className="sr-only" checked={rating === value} onChange={() => setRating(value)} />{label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-3">
            <Button ref={next} look="primary" className="flex-1" disabled={busy} onClick={() => void save()}>Weiter</Button>
            <Speak text={sentence.sv} />
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <p className="satz" lang="sv">
            {parts.before}
            <input ref={field} value={input} onChange={(e) => setInput(e.target.value)} aria-label={`Fehlendes Wort: ${word.de.join(", ")}`} autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
              style={{ width: `${Math.max(form.length + 2, 5)}ch` }} className="inline-block max-w-full rounded-none border-0 border-b-3 border-accent bg-mark/50 px-1 py-0 text-[1.6rem]" />
            {parts.after}
          </p>
          <p>{word.de.join(", ")} <span className="text-muted">({POS[word.pos] ?? word.pos})</span></p>
          {(note || hinted) && <p role="status" className="text-muted">{note} {hinted && <>Hinweis: <span lang="sv">{form[0]}{" _".repeat(form.length - 1)}</span></>}</p>}
          <div className="flex items-center gap-2"><SwedishKeys target={field} value={input} onChange={setInput} /><Button look="quiet" disabled={hinted} onClick={() => { setHinted(true); field.current?.focus(); }}>Hinweis</Button></div>
          <div className="flex gap-3"><Button type="submit" look="primary" className="flex-1" disabled={!input.trim()}>Prüfen</Button><Button onClick={() => { setInput(""); finish("falsch"); }}>Weiss nicht</Button></div>
        </form>
      )}
    </section>
  );
}
