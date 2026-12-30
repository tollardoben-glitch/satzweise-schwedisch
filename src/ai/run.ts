import "server-only";
import { price } from "./config";
import { buildPrompt } from "./prompts";
import { type LlmProvider, ProviderError } from "./provider";
import { type AiUsage, type TaskInput, type TaskName, type TaskOutput, tasks } from "./tasks";

const ATTEMPTS = 3;
export function parseJson(text: string): unknown {
  const body = text.replace(/^\s*```(?:json)?|```\s*$/g, "");
  return JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
}

/** Führt eine Aufgabe aus, prüft die Antwort mit Zod und versucht es bei ungültigem JSON erneut. */
export async function runTask<T extends TaskName>(llm: LlmProvider, task: T, input: TaskInput<T>, wait = 600): Promise<{ data: TaskOutput<T>; usage: AiUsage }> {
  const prompt = buildPrompt(task, input);
  const schema = tasks[task].output;
  const usage: AiUsage = { model: "", inputTokens: 0, outputTokens: 0, usd: 0 };
  let problem = "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, wait * 2 ** (attempt - 1)));
    try {
      const system = problem ? `${prompt.system}\n\nEin früherer Versuch war ungültig (${problem}). Halte das Schema genau ein.` : prompt.system;
      const res = await llm.complete({ system, messages: prompt.messages, schema, maxTokens: prompt.maxTokens });
      const cost = price(res.model, res.inputTokens, res.outputTokens);
      usage.model = res.model;
      usage.inputTokens += res.inputTokens;
      usage.outputTokens += res.outputTokens;
      usage.usd = cost === null || usage.usd === null ? null : usage.usd + cost;
      const parsed = schema.safeParse(parseJson(res.text));
      if (parsed.success) return { data: parsed.data as TaskOutput<T>, usage };
      problem = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      if (e instanceof ProviderError && !e.retryable) throw e;
      if (!(e instanceof ProviderError) && !(e instanceof SyntaxError)) throw e;
      problem = e instanceof SyntaxError ? "kein gültiges JSON" : "";
      if (attempt === ATTEMPTS - 1 && e instanceof ProviderError) throw e;
    }
  }
  throw new ProviderError("Die KI hat keine brauchbare Antwort geliefert.", false);
}
