"use client";
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useState } from "react";
import { cloze } from "@/core/tokens";
import { speaker } from "@/speech";

const styles = {
  primary: "bg-accent text-on-accent border-accent font-bold",
  plain: "bg-surface text-ink border-control",
  quiet: "bg-transparent text-accent border-transparent underline underline-offset-4",
};
export function Button({ look = "plain", className = "", ...p }: ComponentProps<"button"> & { look?: keyof typeof styles }) {
  return <button type="button" {...p} className={`min-h-12 rounded-lg border px-4 py-2 disabled:opacity-50 ${styles[look]} ${className}`} />;
}
export function Notice({ tone = "info", children }: { tone?: "info" | "good" | "bad"; children: ReactNode }) {
  const color = { info: "border-control", good: "border-good text-good", bad: "border-bad text-bad" }[tone];
  return <div role="status" className={`rounded-lg border bg-surface px-4 py-3 ${color}`}>{children}</div>;
}
export const Loading = () => <p role="status" className="py-10 text-muted">Wird geladen …</p>;

/** Satz mit dem Zielwort wie mit Leuchtstift markiert. */
export function Marked({ sentence, form }: { sentence: string; form: string }) {
  const parts = cloze(sentence, form);
  return <span lang="sv">{parts ? <>{parts.before}<mark className="marker">{form}</mark>{parts.after}</> : sentence}</span>;
}
export function useVoice() {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void speaker.available().then((v) => live && setHas(v));
    return () => { live = false; speaker.stop(); };
  }, []);
  return has;
}
export function Speak({ text, slow = false, label = "Anhören" }: { text: string; slow?: boolean; label?: string }) {
  const has = useVoice();
  return has ? <Button onClick={() => void speaker.speak(text, slow ? 0.6 : 0.9)}>{label}</Button> : null;
}
/** Auf Schweizer Tastaturen fehlt å. Die Knöpfe fügen an der Schreibmarke ein. */
export function SwedishKeys({ target, value, onChange }: { target: RefObject<HTMLInputElement | HTMLTextAreaElement | null>; value: string; onChange: (v: string) => void }) {
  const insert = (c: string) => {
    const el = target.current;
    const from = el?.selectionStart ?? value.length, to = el?.selectionEnd ?? value.length;
    onChange(value.slice(0, from) + c + value.slice(to));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + 1, from + 1); });
  };
  return (
    <div className="flex gap-2" role="group" aria-label="Schwedische Buchstaben">
      {["å", "ä", "ö"].map((c) => <Button key={c} className="w-12 px-0 text-lg" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c)}>{c}</Button>)}
    </div>
  );
}
export const money = (usd: number | null) => (usd === null ? "unbekannt" : usd > 0 && usd < 0.01 ? "unter 0.01 USD" : `${usd.toFixed(2)} USD`);
export const message = (e: unknown) => (e instanceof Error ? e.message : "Unbekannter Fehler");
