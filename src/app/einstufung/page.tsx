"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button, Loading, Marked } from "@/components/ui";
import { checkMeaning } from "@/core/answer";
import { type Answer, estimate, isCognate, isDone, levelRange, nextRank } from "@/core/placement";
import type { Word } from "@/core/types";
import { db } from "@/db/db";
import { setKnownRank } from "@/db/repo";

type Item = { word: Word; sentence: string; form: string };
export default function PlacementPage() {
  const router = useRouter();
  const [pool, setPool] = useState<{ words: Map<number, Word>; max: number } | null>(null);
  const [started, setStarted] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [item, setItem] = useState<Item | null>(null);
  const [input, setInput] = useState("");
  const [wrong, setWrong] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof estimate> | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    let live = true;
    void db.words.where("source").equals("kurs").toArray().then((all) => {
      if (!live) return;
      const usable = all.filter((w) => ["noun", "verb", "adj", "adv"].includes(w.pos) && w.rank > 15 && w.sentences.length && !isCognate(w.lemma, w.de));
      setPool({ words: new Map(usable.map((w) => [w.rank, w])), max: Math.max(...all.map((w) => w.rank)) });
    });
    return () => { live = false; };
  }, []);
  const show = async (list: Answer[], from: number) => {
    const rank = nextRank(list, [...pool!.words.keys()], pool!.max);
    if (rank === null || isDone(list, Date.now() - from, pool!.max)) {
      const r = estimate(list, pool!.max);
      const none = !list.some((a) => a.correct);
      await db.placements.add({ at: Date.now(), answers: list, estimate: none ? 0 : r.estimate, low: none ? 0 : r.low, high: r.high });
      setResult(none ? { ...r, estimate: 0, low: 0 } : r);
      return;
    }
    const word = pool!.words.get(rank)!;
    const [id, form] = word.sentences[0];
    const sentence = (await db.sentences.get(id))?.sv ?? form;
    // Zähler und Wort gemeinsam wechseln, damit ein Doppeltipp nicht das alte Wort zweimal wertet.
    setAnswers(list); setItem({ word, sentence, form }); busy.current = false;
    setInput(""); setWrong(false);
    requestAnimationFrame(() => field.current?.focus());
  };
  const record = (correct: boolean) => {
    if (busy.current) return;
    busy.current = true;
    void show([...answers, { rank: item!.word.rank, correct }], started);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checkMeaning(input, [...item!.word.de, ...item!.word.alt])) record(true); else setWrong(true);
  };
  if (!pool) return <Loading />;
  if (result) return (
    <section className="space-y-6">
      <h1>Du kennst etwa {result.estimate} Wörter</h1>
      <p className="satz">Wahrscheinlich {result.low} bis {result.high}, grob {levelRange(result.low, result.high)}.</p>
      <p className="text-muted">Gemessen wurde nur dein Lesewortschatz. Sprechen, Hören und Grammatik können höher oder tiefer liegen. Wir starten vorsichtig am unteren Rand und prüfen angenommene Wörter unterwegs nach.{result.high > pool.max * 0.85 && ` Der Kurs umfasst ${pool.max} Wörter. Für dich bringen eigene Texte unter «Lesen» am meisten.`}</p>
      <Button look="primary" className="w-full" onClick={() => void setKnownRank(db, result.low).then(() => router.push("/"))}>So übernehmen</Button>
      <Button className="w-full" onClick={() => router.push("/einstellungen")}>Niveau selbst festlegen</Button>
    </section>
  );
  if (!item) return (
    <section className="space-y-6">
      <h1>Wie viel Schwedisch kannst du schon?</h1>
      <p>Du siehst Sätze mit einem markierten Wort und tippst seine deutsche Bedeutung. Raten bringt nichts, «Weiss nicht» ist eine gute Antwort. Die Wörter passen sich an, darum liegst du etwa bei der Hälfte falsch.</p>
      <Button look="primary" className="w-full" onClick={() => { const now = Date.now(); setStarted(now); void show([], now); }}>Los</Button>
      <Button className="w-full" onClick={() => router.push("/")}>Zurück</Button>
    </section>
  );
  return (
    <section className="space-y-6">
      <p className="text-sm text-muted">Wort {answers.length + 1} von höchstens 28</p>
      <h1 className="text-base font-normal text-muted">Was heisst das markierte Wort auf Deutsch?</h1>
      <p className="satz"><Marked sentence={item.sentence} form={item.form} /></p>
      {wrong ? (
        <div className="space-y-4" role="status">
          <p>«<span lang="sv">{item.word.lemma}</span>» heisst <strong>{item.word.de.join(", ")}</strong>.{input.trim() && ` Du: ${input}`}</p>
          <Button look="primary" autoFocus className="w-full" onClick={() => record(false)}>Weiter</Button>
          {input.trim() && <Button className="w-full" onClick={() => record(true)}>Das habe ich gemeint</Button>}
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <input ref={field} aria-label="Deutsche Bedeutung" value={input} onChange={(e) => setInput(e.target.value)} autoComplete="off" autoCapitalize="none" className="text-xl" />
          <div className="flex gap-3"><Button type="submit" look="primary" className="flex-1" disabled={!input.trim()}>Prüfen</Button><Button onClick={() => record(false)}>Weiss nicht</Button></div>
        </form>
      )}
    </section>
  );
}
