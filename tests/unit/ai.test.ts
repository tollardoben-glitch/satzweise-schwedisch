import { describe, expect, it, vi } from "vitest";
import { type CompletionRequest, type LlmProvider, ProviderError } from "@/ai/provider";
import { parseJson, runTask } from "@/ai/run";

const input = { word: "hus", sentence: "Ett hus." };
const good = JSON.stringify({ lemma: "hus", german: "das Haus", sentenceGerman: "Ein Haus.", note: "" });
function fake(...steps: (string | Error)[]) {
  const complete = vi.fn<(r: CompletionRequest) => ReturnType<LlmProvider["complete"]>>(async () => {
    const s = steps.shift()!;
    if (s instanceof Error) throw s;
    return { text: s, model: "claude-opus-5-6", inputTokens: 1000, outputTokens: 100 };
  });
  return { complete };
}
describe("KI-Aufgaben", () => {
  it("prüft die Antwort und berechnet die Kosten", async () => {
    const r = await runTask(fake(good), "gloss", input, 0);
    expect(r.data.german).toBe("das Haus");
    expect(r.usage.usd).toBeCloseTo((1000 * 4 + 100 * 20) / 1e6);
  });
  it("versucht es bei ungültigem JSON und falschem Schema erneut und zählt alle Kosten", async () => {
    const llm = fake("Gern!", '{"lemma":1}', "```json\n" + good + "\n```");
    const r = await runTask(llm, "gloss", input, 0);
    expect(llm.complete).toHaveBeenCalledTimes(3);
    expect(llm.complete.mock.calls[2][0].system).toContain("lemma");
    expect(r.usage.inputTokens).toBe(3000);
  });
  it("gibt nach drei Versuchen sauber auf", async () => {
    await expect(runTask(fake("x", "x", "x"), "gloss", input, 0)).rejects.toThrow("keine brauchbare Antwort");
  });
  it("wiederholt nur, was sich lohnt", async () => {
    const bad = fake(new ProviderError("Key ungültig", false), good);
    await expect(runTask(bad, "gloss", input, 0)).rejects.toThrow("Key ungültig");
    expect(bad.complete).toHaveBeenCalledTimes(1);
    expect((await runTask(fake(new ProviderError("überlastet", true), good), "gloss", input, 0)).data.lemma).toBe("hus");
  });
  it("beginnt das Gespräch für die API mit einer Nachricht der Person", async () => {
    const llm = fake('{"reply":"Hej!","german":"Hallo!"}');
    await runTask(llm, "chat", { scenario: "kafe", level: "A2", messages: [{ role: "assistant", text: "Hej" }, { role: "user", text: "Kaffe tack" }] }, 0);
    expect(llm.complete.mock.calls[0][0].messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });
  it("liest JSON auch aus Codeblöcken", () => expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 }));
});
