import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type LlmProvider, ProviderError } from "./provider";

export function anthropicProvider(apiKey: string, model: string): LlmProvider {
  // Das SDK wiederholt Netzwerkfehler, 429 und 5xx selbst.
  const client = new Anthropic({ apiKey, timeout: 45_000, maxRetries: 2 });
  return {
    async complete({ system, messages, schema, maxTokens }) {
      try {
        const res = await client.messages.create({
          model, max_tokens: maxTokens, system, messages,
          output_config: { effort: "low", format: zodOutputFormat(schema) },
        });
        if (res.stop_reason === "refusal") throw new ProviderError("Die KI hat diese Anfrage abgelehnt.", false);
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        return { text, model: res.model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
      } catch (e) {
        if (e instanceof ProviderError) throw e;
        if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("Der API-Key ist ungültig.", false);
        if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Der KI-Anbieter ist gerade ausgelastet.", false);
        if (e instanceof Anthropic.APIConnectionError) throw new ProviderError("Der KI-Anbieter ist nicht erreichbar.", false);
        if (e instanceof Anthropic.APIError) throw new ProviderError(`Fehler beim KI-Anbieter (${e.status ?? "unbekannt"}).`, false);
        throw e;
      }
    },
  };
}
