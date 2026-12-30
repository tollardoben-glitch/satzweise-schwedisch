"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { type ChangeEvent, useEffect, useState } from "react";
import { getCode, setCode } from "@/ai/client";
import { useAi } from "@/components/hooks";
import { Button, Loading, message, Notice, useVoice } from "@/components/ui";
import { dayKey } from "@/core/time";
import type { Settings } from "@/core/types";
import { type Backup, exportBackup, importBackup, parseBackup } from "@/db/backup";
import { ensureCourse } from "@/db/content";
import { db } from "@/db/db";
import { getSettings, saveSettings, setKnownRank } from "@/db/repo";
import { listener } from "@/speech";

const LEVELS = [[0, "Ganz am Anfang"], [300, "Erste Sätze (A1)"], [800, "Grundlagen (A2)"], [1600, "Alltag geht gut (B1)"], [2400, "Fortgeschritten (B1+)"]] as const;
export default function SettingsPage() {
  const settings = useLiveQuery(() => getSettings(db), []);
  const status = useAi(), voice = useVoice();
  const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [theme, setTheme] = useState("system"), [code, setCodeText] = useState("");
  useEffect(() => { queueMicrotask(() => { setTheme(localStorage.getItem("satzweise-theme") ?? "system"); setCodeText(getCode()); }); }, []);
  if (!settings) return <Loading />;
  const select = (key: keyof Settings, label: string, options: readonly (readonly [number, string])[], help?: string) => (
    <label className="block font-bold">{label}<select className="mt-1 font-normal" value={String(settings[key])} onChange={(e) => void saveSettings(db, { [key]: Number(e.target.value) })}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>{help && <span className="mt-1 block text-sm font-normal text-muted">{help}</span>}</label>
  );
  const download = async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await exportBackup(db))], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `satzweise-${dayKey(Date.now())}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNote({ tone: "good", text: "Sicherung gespeichert." });
  };
  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setNote(null);
    try { setPending(parseBackup(await file.text())); } catch (err) { setNote({ tone: "bad", text: message(err) }); }
  };
  const restore = async () => {
    try { await importBackup(db, pending!); if (!(await db.settings.get("contentVersion"))) { location.reload(); return; } await ensureCourse(db); setNote({ tone: "good", text: "Lernstand wiederhergestellt." }); }
    catch (err) { setNote({ tone: "bad", text: `Import fehlgeschlagen, dein bisheriger Stand ist unverändert. ${message(err)}` }); }
    setPending(null);
  };
  const level = [...LEVELS].reverse().find(([v]) => v <= (settings.knownRank ?? 0))![0];
  return (
    <section className="space-y-10">
      <div><Link href="/" className="inline-block py-2 text-accent underline underline-offset-4">Zurück</Link><h1>Einstellungen</h1></div>
      <div className="space-y-6">
        <h2>Lernen</h2>
        {select("minutes", "Lernzeit pro Tag", [10, 15, 20, 30, 45, 60].map((m) => [m, `${m} Minuten`]))}
        {select("newPerDay", "Neue Wörter pro Tag", [0, 4, 6, 8, 10, 12, 15, 20].map((n) => [n, n === 8 ? "8 (empfohlen)" : String(n)]), "Jedes neue Wort braucht in den ersten Monaten etwa fünf Abrufe. Bei 8 pro Tag pendelt sich das bei rund 50 Abrufen täglich ein.")}
        {select("retention", "Ziel-Behaltensquote", [[0.85, "85 %, weniger Wiederholungen"], [0.9, "90 % (empfohlen)"], [0.95, "95 %, rund ein Drittel mehr Aufwand"]])}
        <label className="block font-bold">Startniveau<select className="mt-1 font-normal" value={level} onChange={(e) => void setKnownRank(db, Number(e.target.value))}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><span className="mt-1 block text-sm font-normal text-muted">Häufigere Wörter gelten als bekannt. Bestehende Karten bleiben. Genauer ist der <Link className="text-accent underline" href="/einstufung">Einstufungstest</Link>.</span></label>
      </div>
      <div className="space-y-6">
        <h2>Gerät</h2>
        <label className="block font-bold">Darstellung<select className="mt-1 font-normal" value={theme} onChange={(e) => { setTheme(e.target.value); localStorage.setItem("satzweise-theme", e.target.value); dispatchEvent(new Event("satzweise-theme")); }}><option value="system">Wie das Gerät</option><option value="light">Hell</option><option value="dark">Dunkel</option></select></label>
        <p>Vorlesen: {voice === null ? "wird geprüft" : voice ? "schwedische Stimme vorhanden" : "keine schwedische Stimme gefunden. Du kannst sie in den Sprachausgabe-Einstellungen deines Geräts laden."}</p>
        <p>Spracheingabe: {listener.available() ? "wird unterstützt. Je nach Browser geht der Ton dafür an dessen Hersteller." : "nicht unterstützt, du tippst stattdessen."}</p>
      </div>
      <div className="space-y-4">
        <h2>KI-Funktionen</h2>
        <p>{status === null ? "Wird geprüft …" : status === "bereit" ? "Der Server ist bereit." : status === "aus" ? "Nicht eingerichtet oder nicht erreichbar. Alles andere funktioniert trotzdem." : "Auf dem Server fehlt APP_ACCESS_CODE."}</p>
        {status === "bereit" && <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setCode(code); setNote({ tone: "good", text: "Zugangscode auf diesem Gerät gespeichert." }); }}><label className="block font-bold">Zugangscode<input type="password" autoComplete="off" className="mt-1 font-normal" value={code} onChange={(e) => setCodeText(e.target.value)} /></label><Button type="submit">Code speichern</Button></form>}
      </div>
      <div className="space-y-4">
        <h2>Sicherung</h2>
        <p>Dein Lernstand liegt nur in diesem Browser. Löschst du die Browserdaten, ist er weg. Sichere ihn regelmässig.</p>
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {pending ? <Notice><p>Sicherung vom {new Date(pending.exportedAt).toLocaleDateString("de-CH")} mit {pending.cards.length} Karten und {pending.reviews.length} Antworten. Sie <strong>ersetzt</strong> deinen jetzigen Stand.</p><div className="mt-3 flex gap-3"><Button look="primary" onClick={() => void restore()}>Ersetzen</Button><Button onClick={() => setPending(null)}>Abbrechen</Button></div></Notice>
          : <div className="flex flex-wrap items-center gap-3"><Button look="primary" onClick={() => void download()}>Exportieren</Button><label className="flex min-h-12 cursor-pointer items-center rounded-lg border border-control bg-surface px-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">Importieren<input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void choose(e)} /></label></div>}
      </div>
      <div className="space-y-2 text-sm text-muted">
        <h2 className="text-ink">Quellen</h2>
        <p>Sätze: <a className="underline" href="https://tatoeba.org">Tatoeba</a> (CC BY 2.0). Übersetzungen und Formen: <a className="underline" href="https://en.wiktionary.org">Wiktionary</a> (CC BY-SA 4.0). Worthäufigkeit: <a className="underline" href="https://github.com/hermitdave/FrequencyWords">FrequencyWords</a> aus OpenSubtitles (CC BY-SA 4.0). Alle Daten wurden ausgewählt, verknüpft und in Schweizer Rechtschreibung gebracht. Die Lesetexte sind mit KI für diese App geschrieben.</p>
      </div>
    </section>
  );
}
