"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { useDictionary } from "@/components/hooks";
import { Reader } from "@/components/reader";
import { TextTask } from "@/components/text-step";
import { Button, Loading, Speak } from "@/components/ui";
import { coverage } from "@/core/coverage";
import type { CourseText, UserText } from "@/core/types";
import { loadTexts } from "@/db/content";
import { db } from "@/db/db";
import { knownLemmas } from "@/db/repo";

type Open = { kind: "kurs"; text: CourseText } | { kind: "eigen"; text: UserText } | { kind: "neu" };
export default function Reading() {
  const dictionary = useDictionary();
  const [texts, setTexts] = useState<CourseText[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => { let live = true; loadTexts().then((t) => live && setTexts(t)).catch(() => undefined); return () => { live = false; }; }, []);
  const known = useLiveQuery(() => knownLemmas(db), []);
  const own = useLiveQuery(() => db.texts.orderBy("at").reverse().toArray(), []);
  const reads = useLiveQuery(async () => new Set((await db.reads.toArray()).map((r) => r.textId)), []);
  const rated = useMemo(() => texts && dictionary && known ? texts.map((text) => ({ text, ...coverage(text.body, known, dictionary.lemma) })) : null, [texts, dictionary, known]);
  if (!rated || !dictionary || !known || !own || !reads) return <Loading />;

  if (open) {
    const back = <Button look="quiet" className="-ml-4 mb-4" onClick={() => setOpen(null)}>Alle Texte</Button>;
    if (open.kind === "neu") return <>{back}<NewText onSaved={(text) => setOpen({ kind: "eigen", text })} /></>;
    const c = coverage(open.text.body, known, dictionary.lemma);
    if (open.kind === "kurs") return <>{back}<TextTask text={open.text} {...c} dictionary={dictionary} sessionId={null} onDone={() => setOpen(null)} /></>;
    return (
      <>{back}<section className="space-y-6">
        <div><h1 lang="sv">{open.text.title}</h1><p className="mt-1 text-muted">{Math.round(c.ratio * 100)} % der Wörter kennst du.{c.ratio < 0.85 && " Das ist anstrengend. Unter 85 % lernst du mit einem leichteren Text mehr."}</p></div>
        <Speak text={open.text.body} label="Text anhören" />
        <Reader body={open.text.body} dictionary={dictionary} unknown={c.unknown} />
        <Button onClick={() => { if (confirm("Diesen Text löschen? Gespeicherte Karten bleiben.")) void db.texts.delete(open.text.id).then(() => setOpen(null)); }}>Text löschen</Button>
      </section></>
    );
  }
  return (
    <section className="space-y-8">
      <div className="space-y-4"><h1>Lesen</h1><p>Ideal ist, wenn du etwa 95 % der Wörter schon kennst.</p><Button look="primary" onClick={() => setOpen({ kind: "neu" })}>Eigenen Text einfügen</Button></div>
      {own.length > 0 && <div><h2>Deine Texte</h2><ul>{own.map((t) => <Row key={t.id} title={t.title} ratio={coverage(t.body, known, dictionary.lemma).ratio} onOpen={() => setOpen({ kind: "eigen", text: t })} />)}</ul></div>}
      <div><h2>Kurstexte</h2><ul>{[...rated].sort((a, b) => a.text.level - b.text.level).map((r) => <Row key={r.text.id} title={r.text.title} ratio={r.ratio} read={reads.has(r.text.id)} onOpen={() => setOpen({ kind: "kurs", text: r.text })} />)}</ul></div>
    </section>
  );
}
function Row({ title, ratio, read, onOpen }: { title: string; ratio: number; read?: boolean; onOpen: () => void }) {
  return <li className="border-b border-line"><button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center justify-between gap-4 text-left"><span lang="sv">{title}{read && <span lang="de" className="text-sm text-muted"> (gelesen)</span>}</span><span className={`tabular-nums ${ratio >= 0.95 ? "font-bold text-good" : "text-muted"}`}>{Math.round(ratio * 100)} %</span></button></li>;
}
function NewText({ onSaved }: { onSaved: (t: UserText) => void }) {
  const [title, setTitle] = useState(""), [body, setBody] = useState("");
  const save = async () => {
    const t: UserText = { id: crypto.randomUUID(), title: title.trim() || `${body.trim().slice(0, 40)} …`, body: body.trim(), at: Date.now() };
    await db.texts.add(t);
    onSaved(t);
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h1>Eigenen Text einfügen</h1>
      <label className="block">Titel<input lang="sv" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="block">Schwedischer Text<textarea lang="sv" rows={10} required maxLength={30000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <Button type="submit" look="primary" className="w-full" disabled={!body.trim()}>Speichern und lesen</Button>
    </form>
  );
}
