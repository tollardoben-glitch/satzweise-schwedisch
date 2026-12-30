import { z } from "zod";
import { errorTypes } from "@/core/types";

/** Ein- und Ausgaben aller KI-Aufgaben. Wird von Browser und Server benutzt, enthält keine Prompts. */
const level = z.string().max(40);
const line = z.string().trim().min(1).max(600);
const correction = z.object({ type: z.enum(errorTypes), wrong: z.string(), right: z.string(), explanation: z.string() });
export type Correction = z.infer<typeof correction>;
const messages = z.array(z.object({ role: z.enum(["user", "assistant"]), text: line })).max(60);

export const scenarios = [
  { id: "kafe", title: "Im Café bestellen", role: "Bedienung in einem Café in Göteborg", start: "Hej och välkommen! Vad får det vara?" },
  { id: "granne", title: "Neue Nachbarin im Treppenhaus", role: "neue Nachbarin im gleichen Haus", start: "Hej! Är det du som bor här bredvid?" },
  { id: "lakare", title: "Beim Arzt", role: "Ärztin in einer Vårdcentral", start: "Hej, kom in och sätt dig. Hur mår du i dag?" },
  { id: "tag", title: "Unterhaltung im Zug", role: "Mitreisender im Zug nach Stockholm", start: "Ursäkta, är den här platsen ledig?" },
  { id: "bostad", title: "Wohnungsbesichtigung", role: "Vermieter, der eine Wohnung zeigt", start: "Välkommen! Det här är köket. Letar du efter en lägenhet för dig själv?" },
  { id: "jobb", title: "Vorstellungsgespräch", role: "Chefin eines kleinen Betriebs", start: "Hej, vad roligt att du kunde komma. Kan du berätta lite om dig själv?" },
  { id: "affar", title: "Kleider umtauschen", role: "Verkäufer in einem Kleidergeschäft", start: "Hej! Kan jag hjälpa dig med något?" },
  { id: "helg", title: "Was hast du am Wochenende gemacht?", role: "Arbeitskollege bei der Fika", start: "Tjena! Hur var din helg?" },
] as const;

export const tasks = {
  chat: {
    input: z.object({ scenario: z.enum(scenarios.map((s) => s.id)), level, messages: messages.min(1) }),
    output: z.object({ reply: z.string().min(1), german: z.string().min(1) }),
  },
  review: {
    input: z.object({ level, messages: messages.min(2) }),
    output: z.object({ corrections: z.array(correction).max(8), summary: z.string() }),
  },
  correct: {
    input: z.object({ level, assignment: z.string().max(300), text: z.string().trim().min(1).max(2000) }),
    output: z.object({ acceptable: z.boolean(), corrected: z.string(), corrections: z.array(correction).max(8) }),
  },
  gloss: {
    input: z.object({ word: z.string().min(1).max(60), sentence: line }),
    output: z.object({ lemma: z.string().min(1), german: z.string().min(1), sentenceGerman: z.string().min(1), note: z.string() }),
  },
  exercises: {
    input: z.object({ level, errors: z.array(z.object({ type: z.enum(errorTypes), wrong: z.string().max(300), right: z.string().max(300) })).min(1).max(8) }),
    output: z.object({ items: z.array(z.object({ type: z.enum(errorTypes), german: z.string().min(1), wrong: z.string().min(1), right: z.string().min(1), explanation: z.string() })).min(1).max(6) }),
  },
} as const;
export type TaskName = keyof typeof tasks;
export type TaskInput<T extends TaskName> = z.infer<(typeof tasks)[T]["input"]>;
export type TaskOutput<T extends TaskName> = z.infer<(typeof tasks)[T]["output"]>;
export type AiUsage = { model: string; inputTokens: number; outputTokens: number; usd: number | null };
export type AiStatus = "aus" | "code-fehlt" | "bereit";
export const isTask = (s: string): s is TaskName => Object.hasOwn(tasks, s);
