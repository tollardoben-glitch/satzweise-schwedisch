import "server-only";
import { anthropicProvider } from "./anthropic";
import { openAiCompatibleProvider } from "./openai-compatible";
import type { LlmProvider } from "./provider";
import type { AiStatus } from "./tasks";

const env = (k: string) => process.env[k]?.trim() || undefined;
const DEFAULT_MODEL = "claude-opus-5-6";
/** USD pro Million Tokens (Eingabe, Ausgabe), Stand Dezember 2026. Über .env übersteuerbar. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-6": [4, 20], "claude-sonnet-5-6": [2, 10], "claude-haiku-5-5": [0.1, 0.5],
};

export function provider(): LlmProvider | null {
  const key = env("AI_API_KEY");
  if (!key) return null;
  if (env("AI_PROVIDER") === "openai-compatible") {
    const url = env("AI_BASE_URL"), model = env("AI_MODEL");
    return url && model ? openAiCompatibleProvider(url, key, model) : null;
  }
  return anthropicProvider(key, env("AI_MODEL") ?? DEFAULT_MODEL);
}
export function status(): AiStatus {
  return !provider() ? "aus" : env("APP_ACCESS_CODE") ? "bereit" : "code-fehlt";
}
export const accessCode = () => env("APP_ACCESS_CODE");
export const dailyLimit = () => Number(env("AI_DAILY_REQUESTS") ?? 300);
export function price(model: string, input: number, output: number): number | null {
  const own = [env("AI_PRICE_INPUT"), env("AI_PRICE_OUTPUT")].map((v) => (v === undefined ? NaN : Number(v)));
  const [i, o] = own.every((n) => Number.isFinite(n) && n >= 0) ? own : (PRICES[model] ?? [NaN, NaN]);
  return Number.isFinite(i) ? (input * i + output * o) / 1e6 : null;
}
