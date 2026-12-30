import type { AppDb } from "@/db/db";
import { type AiStatus, type AiUsage, type TaskInput, type TaskName, type TaskOutput, tasks } from "./tasks";

const CODE = "satzweise-code";
export const getCode = () => localStorage.getItem(CODE) ?? "";
export const setCode = (c: string) => localStorage.setItem(CODE, c.trim());
export class AiError extends Error {}

export async function aiStatus(): Promise<AiStatus> {
  try {
    const res = await fetch("/api/ai/status");
    if (!res.ok) return "aus";
    return ((await res.json()) as { status: AiStatus }).status;
  } catch {
    return "aus";
  }
}
async function cacheKey(task: string, input: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify([task, input]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Gleiche Anfragen werden nur einmal bezahlt. Jede bezahlte Anfrage landet in der Kostenübersicht. */
export async function ai<T extends TaskName>(db: AppDb, task: T, input: TaskInput<T>, sessionId: string | null = null): Promise<TaskOutput<T>> {
  const schema = tasks[task].output;
  const key = await cacheKey(task, input);
  const hit = schema.safeParse((await db.aiCache.get(key))?.value);
  if (hit.success) return hit.data as TaskOutput<T>;
  let res: Response;
  try {
    res = await fetch(`/api/ai/${task}`, { method: "POST", headers: { "Content-Type": "application/json", "x-access-code": encodeURIComponent(getCode()) }, body: JSON.stringify(input) });
  } catch {
    throw new AiError("Keine Verbindung. Alles ohne KI funktioniert weiter.");
  }
  const body = (await res.json().catch(() => null)) as { data?: unknown; usage?: AiUsage; error?: string } | null;
  if (!res.ok || !body?.usage) throw new AiError(body?.error ?? "Die KI ist gerade nicht verfügbar.");
  await db.usage.add({ at: Date.now(), sessionId, task, ...body.usage });
  const data = schema.safeParse(body.data);
  if (!data.success) throw new AiError("Die KI hat keine brauchbare Antwort geliefert.");
  await db.aiCache.put({ key, value: data.data, at: Date.now() });
  return data.data as TaskOutput<T>;
}
