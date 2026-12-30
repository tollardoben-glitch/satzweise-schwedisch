import { createHash, timingSafeEqual } from "node:crypto";
import { accessCode, dailyLimit, provider, status } from "@/ai/config";
import { ProviderError } from "@/ai/provider";
import { runTask } from "@/ai/run";
import { isTask, tasks } from "@/ai/tasks";

export const maxDuration = 120;
const fail = (error: string, code: number) => Response.json({ error }, { status: code });
const same = (a: string, b: string) => {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
};
/** Zähler im Prozessspeicher: Schutz vor Ausreissern. Das harte Limit gehört ins Konto beim Anbieter. */
const counter = { day: "", requests: 0, failures: 0 };

export async function GET(_: Request, { params }: { params: Promise<{ task: string }> }) {
  return (await params).task === "status" ? Response.json({ status: status() }, { headers: { "Cache-Control": "no-store" } }) : fail("Nicht gefunden.", 404);
}

export async function POST(req: Request, { params }: { params: Promise<{ task: string }> }) {
  const { task } = await params;
  if (!isTask(task)) return fail("Nicht gefunden.", 404);
  const llm = provider(), code = accessCode();
  if (!llm) return fail("Auf dem Server ist kein KI-Zugang eingerichtet.", 503);
  if (!code) return fail("Auf dem Server fehlt APP_ACCESS_CODE.", 503);

  const today = new Date().toISOString().slice(0, 10);
  if (counter.day !== today) Object.assign(counter, { day: today, requests: 0, failures: 0 });
  if (counter.failures >= 50) return fail("Zu viele falsche Zugangscodes. Morgen geht es wieder.", 429);
  if (!same(req.headers.get("x-access-code") ?? "", encodeURIComponent(code))) {
    counter.failures++;
    return fail("Der Zugangscode stimmt nicht. Du kannst ihn in den Einstellungen eingeben.", 401);
  }
  if (counter.requests >= dailyLimit()) return fail("Das Tageslimit für KI-Anfragen ist erreicht.", 429);

  const input = tasks[task].input.safeParse(await req.json().catch(() => null));
  if (!input.success) return fail("Ungültige Anfrage.", 400);
  counter.requests++;
  try {
    return Response.json(await runTask(llm, task, input.data as never));
  } catch (e) {
    if (e instanceof ProviderError) return fail(e.message, 502);
    console.error("KI-Aufgabe fehlgeschlagen:", task, e instanceof Error ? e.message : "unbekannt");
    return fail("Die KI ist gerade nicht verfügbar.", 500);
  }
}
