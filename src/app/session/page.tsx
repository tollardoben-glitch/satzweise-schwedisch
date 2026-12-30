"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CardStep } from "@/components/card-step";
import { ErrorDrill } from "@/components/error-drill";
import { useDictionary } from "@/components/hooks";
import { TaskStep } from "@/components/task-step";
import { chooseInput, readableSentences, TextStep } from "@/components/text-step";
import { Button, Loading, message, money, Notice } from "@/components/ui";
import type { LearnerError, Step } from "@/core/types";
import { db } from "@/db/db";
import { nextStep, startSession } from "@/db/repo";

const NAMES: Record<Step, string> = { karten: "Wörter", fehler: "Eigene Fehler", text: "Text", aufgabe: "Selber sprechen" };

export default function SessionPage() {
  const router = useRouter();
  const dictionary = useDictionary();
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!dictionary) return;
    let live = true;
    void (async () => {
      const [input, items] = await Promise.all([chooseInput(dictionary), readableSentences(dictionary, 4)]);
      const s = await startSession(db, Date.now(), { hasText: input.kind !== "nichts", hasTask: items.length >= 3 });
      if (live) setId(s.id);
    })().catch((e: unknown) => live && setError(message(e)));
    return () => { live = false; };
  }, [dictionary]);
  const session = useLiveQuery(async () => (id ? await db.sessions.get(id) : undefined), [id]);
  const usd = useLiveQuery(async () => (id ? (await db.usage.where("sessionId").equals(id).toArray()).reduce((s, u) => s + (u.usd ?? 0), 0) : 0), [id]) ?? 0;
  const done = useCallback(() => { if (id) void nextStep(db, id, Date.now()); }, [id]);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!session || !dictionary) return <Loading />;
  const step = session.steps[session.step];
  if (session.finishedAt !== null || !step) return (
    <section className="space-y-6">
      <h1>{session.answered || session.steps.length ? "Geschafft für heute" : "Heute ist nichts fällig"}</h1>
      {session.answered > 0 && <p className="satz">{session.correct} von {session.answered} Antworten sassen{session.introduced > 0 && `, ${session.introduced} neue Wörter`}.</p>}
      <p className="text-muted">Was du nicht wusstest, kommt genau dann wieder, wenn du es fast vergessen hast.</p>
      {usd > 0 && <p>KI-Kosten dieser Session: {money(usd)}</p>}
      <Button look="primary" className="w-full" onClick={() => router.push("/")}>Zur Übersicht</Button>
    </section>
  );
  const cards = step === "karten";
  return (
    <>
      <header className="mb-8 space-y-3">
        <div className="flex items-center justify-between text-sm text-muted">
          <span>{NAMES[step]}{cards ? `, ${Math.min(session.position + 1, session.queue.length)} von ${session.queue.length}` : ""}{session.steps.length > 1 && ` (Teil ${session.step + 1} von ${session.steps.length})`}{usd > 0 && `, KI ${money(usd)}`}</span>
          <Button look="quiet" className="-my-2 -mr-4 text-sm" onClick={() => router.push("/")}>Pause</Button>
        </div>
        <div className="h-1 bg-line" aria-hidden><div className="h-1 bg-accent" style={{ width: `${((session.step + (cards ? session.position / Math.max(1, session.queue.length) : 0)) / session.steps.length) * 100}%` }} /></div>
      </header>
      {cards ? <CardStep session={session} dictionary={dictionary} onDone={done} />
        : step === "fehler" ? <DueErrors onDone={done} />
        : step === "text" ? <TextStep dictionary={dictionary} sessionId={session.id} onDone={done} />
        : <TaskStep dictionary={dictionary} sessionId={session.id} onDone={done} />}
    </>
  );
}
function DueErrors({ onDone }: { onDone: () => void }) {
  const [errors, setErrors] = useState<LearnerError[] | null>(null);
  useEffect(() => {
    let live = true;
    void db.errors.where("due").belowOrEqual(Date.now()).filter((e) => !e.resolved).limit(5).toArray().then((e) => {
      if (!live) return;
      if (e.length) setErrors(e); else onDone();
    });
    return () => { live = false; };
  }, [onDone]);
  return errors ? <ErrorDrill errors={errors} onDone={onDone} /> : <Loading />;
}
