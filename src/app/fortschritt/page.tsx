"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { Loading, money } from "@/components/ui";
import { levelRange } from "@/core/placement";
import { summary, topErrors, trueRetention } from "@/core/progress";
import { DAY } from "@/core/time";
import { db } from "@/db/db";
import { getSettings } from "@/db/repo";

export default function Progress() {
  const d = useLiveQuery(async () => {
    const now = Date.now();
    const [cards, reviews, errors, assumed, usage, placement, settings] = await Promise.all([db.cards.toArray(), db.reviews.where("at").above(now - 90 * DAY).toArray(), db.errors.toArray(), db.words.where("status").equals("angenommen").count(), db.usage.toArray(), db.placements.orderBy("at").last(), getSettings(db)]);
    return { ...summary(cards, now), month: trueRetention(reviews, now - 30 * DAY), week: trueRetention(reviews, now - 7 * DAY), errors: topErrors(errors), assumed, usd: usage.reduce((s, u) => s + (u.usd ?? 0), 0), placement, settings };
  }, []);
  if (!d) return <Loading />;
  const goal = Math.round(d.settings.retention * 100);
  const enough = d.month.total >= 30 && d.month.rate !== null;
  return (
    <section className="space-y-10">
      <h1>Fortschritt</h1>
      <div><p className="text-5xl font-bold tabular-nums">{d.mastered}</p><p className="mt-1 text-lg">Wörter beherrschst du sicher</p><p className="text-muted">Das heisst: In drei Wochen weisst du sie noch mit mindestens 90 % Wahrscheinlichkeit. {d.learning} weitere sind in Arbeit.{d.assumed > 0 && ` ${d.assumed} Wörter gelten nach der Einstufung als bekannt und werden stichprobenweise geprüft.`}</p></div>
      <div><p className="text-5xl font-bold tabular-nums">{enough ? `${Math.round(d.month.rate! * 100)} %` : "–"}</p><p className="mt-1 text-lg">hast du beim Wiederholen noch gewusst</p>
        <p className="text-muted">{enough ? `Gemessen an ${d.month.total} Abrufen der letzten 30 Tage, jeweils mindestens einen Tag nach dem letzten Mal. Ziel: ${goal} %.${d.month.rate! < d.settings.retention - 0.07 ? " Du liegst darunter. Weniger neue Wörter pro Tag helfen am meisten." : ""}` : `Dafür braucht es mindestens 30 Abrufe nach einem Tag oder mehr, bisher sind es ${d.month.total}.`}</p></div>
      <div><h2>Häufigste Fehler</h2>{d.errors.length ? <ol className="mt-2">{d.errors.map((e) => <li key={e.type} className="flex justify-between border-b border-line py-2"><span>{e.type}</span><span className="tabular-nums">{e.total}, davon {e.open} offen</span></li>)}</ol> : <p className="mt-2 text-muted">Noch keine gespeichert.</p>}</div>
      <dl className="space-y-2 text-muted">
        <div><dt className="inline">Bis morgen fällig: </dt><dd className="inline">{d.dueTomorrow} Karten</dd></div>
        {d.placement && <div><dt className="inline">Letzte Einstufung: </dt><dd className="inline">{d.placement.low} bis {d.placement.high} Wörter ({levelRange(d.placement.low, d.placement.high)})</dd></div>}
        <div><dt className="inline">KI-Kosten insgesamt: </dt><dd className="inline">{money(d.usd)}</dd></div>
      </dl>
    </section>
  );
}
