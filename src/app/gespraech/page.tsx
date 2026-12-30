"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ai } from "@/ai/client";
import { scenarios, type TaskOutput } from "@/ai/tasks";
import { Corrections } from "@/components/corrections";
import { ErrorDrill } from "@/components/error-drill";
import { levelText, useAi } from "@/components/hooks";
import { Button, Loading, message, money, Notice, Speak, SwedishKeys } from "@/components/ui";
import type { LearnerError } from "@/core/types";
import { db } from "@/db/db";
import { addError } from "@/db/repo";
import { listener, speaker } from "@/speech";

type Scenario = (typeof scenarios)[number];
type Line = { role: "user" | "assistant"; text: string; german?: string };

export default function Talk() {
  const status = useAi();
  const [scenario, setScenario] = useState<Scenario | null>(null);
  if (status === null) return <Loading />;
  if (status !== "bereit") return (
    <section className="space-y-5">
      <h1>Gespräch</h1>
      <Notice>{status === "aus" ? "Für freie Gespräche braucht der Server einen KI-Zugang und dein Gerät eine Verbindung. Im Moment fehlt eines davon." : "Der KI-Zugang ist da, aber auf dem Server fehlt noch der Zugangscode (APP_ACCESS_CODE)."}</Notice>
      <p>Sprechen und schreiben kannst du trotzdem: Jede <Link className="text-accent underline" href="/">Session</Link> endet mit einer Aufgabe zum Übersetzen, Nachsprechen oder Diktat.</p>
    </section>
  );
  if (scenario) return <Chat key={scenario.id} scenario={scenario} onClose={() => setScenario(null)} />;
  return (
    <section className="space-y-6">
      <div><h1>Worüber willst du reden?</h1><p className="mt-2 text-muted">Schreib oder sprich drauflos. Korrekturen kommen gesammelt am Schluss.</p></div>
      <ul>{scenarios.map((s) => <li key={s.id} className="border-b border-line"><button type="button" className="min-h-14 w-full text-left" onClick={() => setScenario(s)}>{s.title}</button></li>)}</ul>
    </section>
  );
}
function Chat({ scenario, onClose }: { scenario: Scenario; onClose: () => void }) {
  const [id] = useState(() => `gespraech-${crypto.randomUUID()}`);
  const [lines, setLines] = useState<Line[]>([{ role: "assistant", text: scenario.start }]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<TaskOutput<"review"> | null>(null);
  const [drill, setDrill] = useState<LearnerError[] | null>(null);
  const field = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null);
  const usd = useLiveQuery(async () => (await db.usage.where("sessionId").equals(id).toArray()).reduce((s, u) => s + (u.usd ?? 0), 0), [id]) ?? 0;
  useEffect(() => { void speaker.speak(scenario.start); return () => { speaker.stop(); listener.stop(); }; }, [scenario]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [lines, busy]);
  const spoken = lines.filter((l) => l.role === "user").length;
  const plain = (l: Line[]) => l.map(({ role, text: t }) => ({ role, text: t }));

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const mine = text.trim();
    if (!mine || busy) return;
    const next: Line[] = [...lines, { role: "user", text: mine }];
    setLines(next); setText(""); setBusy(true); setError("");
    try {
      const r = await ai(db, "chat", { scenario: scenario.id, level: await levelText(), messages: plain(next).slice(-41) }, id);
      setLines([...next, { role: "assistant", text: r.reply, german: r.german }]);
      void speaker.speak(r.reply);
    } catch (err) {
      // Nichts verlieren: Der Satz kommt zurück ins Eingabefeld.
      setLines(lines); setText(mine); setError(message(err));
    } finally { setBusy(false); field.current?.focus(); }
  };
  const record = async () => {
    speaker.stop(); setHearing(true); setError("");
    try { const heard = await listener.listen(); setText((t) => `${t} ${heard}`.trim()); field.current?.focus(); } catch (err) { setError(message(err)); } finally { setHearing(false); }
  };
  const finish = async () => {
    speaker.stop(); setBusy(true); setError("");
    try {
      const r = await ai(db, "review", { level: await levelText(), messages: plain(lines).slice(-60) }, id);
      const now = Date.now();
      for (const c of r.corrections) await addError(db, { ...c, origin: "gespräch" }, now);
      await db.conversations.add({ scenario: scenario.id, at: now, messages: plain(lines), finished: true });
      setReview(r);
    } catch (err) { setError(message(err)); } finally { setBusy(false); }
  };

  if (drill) return <ErrorDrill errors={drill} onDone={onClose} />;
  if (review) return (
    <section className="space-y-6">
      <h1>Rückblick</h1><p>{review.summary}</p><Corrections items={review.corrections} />
      <p className="text-muted">KI-Kosten dieses Gesprächs: {money(usd)}</p>
      {review.corrections.length > 0 && <Button look="primary" className="w-full" onClick={() => setDrill(review.corrections.map((c) => ({ ...c, origin: "gespräch", at: 0, due: 0, streak: 0, resolved: false })))}>Sätze selbst verbessern</Button>}
      <Button className="w-full" onClick={onClose}>Beenden</Button>
    </section>
  );
  return (
    <section className="space-y-5">
      <div className="flex items-start justify-between gap-3"><div><h1>{scenario.title}</h1>{usd > 0 && <p className="text-sm text-muted">KI {money(usd)}</p>}</div><Button disabled={busy} onClick={() => (spoken ? void finish() : onClose())}>{spoken ? "Abschliessen" : "Zurück"}</Button></div>
      <ol className="space-y-4" aria-live="polite">{lines.map((l, i) => (
        <li key={i} className={l.role === "user" ? "ml-10 rounded-lg bg-mark/50 px-4 py-3" : "mr-6"}>
          <span className="sr-only">{l.role === "user" ? "Du: " : "Gegenüber: "}</span><p lang="sv" className="text-lg">{l.text}</p>
          {l.german && <details className="text-muted"><summary className="py-1 text-sm">Übersetzung</summary>{l.german}</details>}
          {l.role === "assistant" && i === lines.length - 1 && <div className="mt-2"><Speak text={l.text} slow label="Langsam hören" /></div>}
        </li>
      ))}{busy && <li className="text-muted">Einen Moment …</li>}</ol>
      {error && <Notice tone="bad">{error}</Notice>}
      <form className="space-y-3" onSubmit={(e) => void send(e)}>
        <textarea ref={field} lang="sv" rows={2} maxLength={600} aria-label="Deine Antwort" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) void send(e); }} spellCheck={false} />
        <div className="flex flex-wrap gap-2"><SwedishKeys target={field} value={text} onChange={setText} />
          {listener.available() && <Button aria-pressed={hearing} onClick={() => (hearing ? listener.stop() : void record())}>{hearing ? "Stopp" : "Sprechen"}</Button>}
          <Button type="submit" look="primary" className="flex-1" disabled={busy || !text.trim()}>Senden</Button></div>
        {hearing && <p role="status">Ich höre zu. Danach kannst du den Text noch anpassen.</p>}
      </form>
      <div ref={end} />
    </section>
  );
}
