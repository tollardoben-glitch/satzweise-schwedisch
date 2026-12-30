import { createServer } from "node:http";
/** Spielt einen OpenAI-kompatiblen Anbieter. Die erste Antwort ist absichtlich kaputt, um den Retry zu prüfen. */
export function startFakeLlm(port) {
  const state = { calls: 0 };
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const system = JSON.parse(body).messages[0].content;
    state.calls++;
    const c = { type: "Satzbau", wrong: "I dag jag äter fisk.", right: "I dag äter jag fisk.", explanation: "Das Verb steht im Hauptsatz an zweiter Stelle." };
    const out = system.includes("Rollenspiel") ? { reply: "Vad vill du dricka till?", german: "Was möchtest du dazu trinken?" }
      : system.includes("beendetes Übungsgespräch") ? { corrections: [c], summary: "Du kannst bestellen. Übe die Wortstellung." }
      : system.includes("Erkläre ein Wort") ? { lemma: "hus", german: "das Haus", sentenceGerman: "Ein Satz.", note: "" }
      : system.includes("Erzeuge vier neue") ? { items: [{ ...c, german: "Heute esse ich Fisch" }] }
      : { acceptable: false, corrected: "I dag äter jag fisk.", corrections: [c] };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ model: "test", choices: [{ message: { content: state.calls === 1 ? "kaputt" : JSON.stringify(out) } }], usage: { prompt_tokens: 1000, completion_tokens: 200 } }));
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ state, close: () => server.close() })));
}
