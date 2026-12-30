import "server-only";
import { z } from "zod";
import { type LlmProvider, ProviderError } from "./provider";

const reply = z.object({
  model: z.string().optional(),
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

/** Für OpenAI, Mistral, Ollama und andere Dienste mit dem Endpunkt /chat/completions. */
export function openAiCompatibleProvider(baseUrl: string, apiKey: string, model: string): LlmProvider {
  return {
    async complete({ system, messages, schema }) {
      let res: Response;
      try {
        res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(45_000),
          body: JSON.stringify({
            model, response_format: { type: "json_object" },
            messages: [{ role: "system", content: `${system}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(z.toJSONSchema(schema))}` }, ...messages],
          }),
        });
      } catch {
        throw new ProviderError("Der KI-Anbieter ist nicht erreichbar.", true);
      }
      if (!res.ok) throw new ProviderError(`Fehler beim KI-Anbieter (${res.status}).`, res.status === 429 || res.status >= 500);
      const data = reply.safeParse(await res.json().catch(() => null));
      if (!data.success) throw new ProviderError("Unerwartete Antwort des KI-Anbieters.", true);
      const { choices, usage, model: used } = data.data;
      return { text: choices[0].message.content ?? "", model: used ?? model, inputTokens: usage?.prompt_tokens ?? 0, outputTokens: usage?.completion_tokens ?? 0 };
    },
  };
}
