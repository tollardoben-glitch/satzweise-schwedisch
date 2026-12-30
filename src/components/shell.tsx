"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { ensureCourse } from "@/db/content";
import { db } from "@/db/db";
import { Button, Loading, message, Notice } from "./ui";

const nav = [["/", "Heute"], ["/lesen", "Lesen"], ["/gespraech", "Sprechen"], ["/fehler", "Fehler"], ["/fortschritt", "Fortschritt"]] as const;

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [state, setState] = useState<"laden" | "bereit" | { error: string }>("laden");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    ensureCourse(db).then(() => live && setState("bereit"), (e: unknown) => live && setState({ error: message(e) }));
    return () => { live = false; };
  }, [attempt]);
  useEffect(() => {
    void navigator.storage?.persist?.();
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  const focus = path === "/session" || path === "/einstufung";
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col px-5">
      <a href="#inhalt" className="sr-only focus:not-sr-only focus:py-3">Zum Inhalt</a>
      <main id="inhalt" className={`flex-1 pt-[max(1.5rem,env(safe-area-inset-top))] ${focus ? "pb-8" : "pb-28"}`}>
        {state === "bereit" ? children : state === "laden" ? <Loading /> : (
          <div className="space-y-4 py-10"><Notice tone="bad">{state.error}</Notice><Button look="primary" onClick={() => { setState("laden"); setAttempt(attempt + 1); }}>Erneut laden</Button></div>
        )}
      </main>
      {!focus && (
        <nav aria-label="Hauptnavigation" className="fixed inset-x-0 bottom-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
          <ul className="mx-auto flex max-w-2xl">
            {nav.map(([href, label]) => {
              const on = path === href;
              return <li key={href} className="flex-1"><Link href={href} prefetch={false} aria-current={on ? "page" : undefined} className={`flex min-h-14 items-center justify-center border-t-4 px-0.5 text-[0.84rem] ${on ? "border-accent font-bold text-accent" : "border-transparent text-muted"}`}>{label}</Link></li>;
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
