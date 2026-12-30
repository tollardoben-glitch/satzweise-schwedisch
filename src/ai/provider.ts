import "server-only";
import type { z } from "zod";

export type CompletionRequest = {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  schema: z.ZodType;
  maxTokens: number;
};
export type Completion = { text: string; model: string; inputTokens: number; outputTokens: number };

/** Mehr muss ein Anbieter nicht können. Validierung, Wiederholung und Kosten liegen in run.ts. */
export interface LlmProvider {
  complete(request: CompletionRequest): Promise<Completion>;
}
export class ProviderError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}
