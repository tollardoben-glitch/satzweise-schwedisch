"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Loading } from "@/components/ui";
import { db } from "@/db/db";
import { dayKey } from "@/core/time";
import { dayStats, nextNewWords, openSession, setKnownRank } from "@/db/repo";

export default function Today() {
  const router = useRouter();
  const data = useLiveQuery(async () => {
    const now = Date.now();
    const stats = await dayStats(db, now);
    return { ...stats, open: await openSession(db, now), fresh: (await nextNewWords(db, stats.plan.fresh)).length, done: await db.sessions.where("day").equals(dayKey(now)).filter((s) => s.finishedAt !== null).count() };
  }, []);
  if (!data) return <Loading />;
  if (data.settings.knownRank === null) return (
    <section className="space-y-6">
      <h1>Schwedisch lernen, Satz für Satz</h1>
      <p>Damit du nichts lernst, was du schon kannst, schätzt ein kurzer Test deinen Wortschatz. Er dauert höchstens fünf Minuten.</p>
      <div className="grid gap-3">
        <Button look="primary" onClick={() => router.push("/einstufung")}>Einstufungstest starten</Button>
        <Button onClick={() => void setKnownRank(db, 0)}>Ich fange bei null an</Button>
      </div>
      <p className="text-muted">Einen Stand von einem anderen Gerät kannst du in den <Link className="text-accent underline" href="/einstellungen">Einstellungen</Link> importieren.</p>
    </section>
  );
  const { plan, open, fresh, due, done } = data;
  const nothing = !open && plan.reviews + fresh === 0;
  return (
    <section className="space-y-8">
      <div className="flex items-start justify-between"><h1>{open ? "Weiter, wo du warst" : nothing ? "Für heute ist alles gelernt" : done ? "Noch eine Runde?" : "Deine Session für heute"}</h1><Link href="/einstellungen" className="-my-2 py-3 pl-4 text-accent underline underline-offset-4">Einstellungen</Link></div>
      {open ? <p className="satz">Karte {Math.min(open.position + 1, open.queue.length)} von {open.queue.length}</p> : (
        <dl className="space-y-4">
          <div className="flex items-baseline gap-4"><dd className="w-16 text-right text-4xl font-bold tabular-nums">{plan.reviews}</dd><dt>Wiederholungen{due.length > plan.reviews && <span className="block text-sm text-muted">{due.length} sind fällig, der Rest kommt morgen</span>}</dt></div>
          <div className="flex items-baseline gap-4"><dd className="w-16 text-right text-4xl font-bold tabular-nums">{fresh}</dd><dt>neue Wörter{plan.fresh < data.settings.newPerDay && !done && <span className="block text-sm text-muted">weniger als sonst, zuerst die Wiederholungen</span>}</dt></div>
        </dl>
      )}
      {nothing ? <p>Morgen geht es weiter. Wenn du noch magst: <Link className="text-accent underline" href="/lesen">etwas lesen</Link> bringt mehr als Karten auf Vorrat.</p>
        : <Button look="primary" className="w-full text-lg" onClick={() => router.push("/session")}>{open ? "Fortsetzen" : "Starten"}</Button>}
    </section>
  );
}
