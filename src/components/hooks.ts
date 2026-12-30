"use client";
import { useEffect, useState } from "react";
import { aiStatus } from "@/ai/client";
import type { AiStatus } from "@/ai/tasks";
import type { Dictionary } from "@/core/dictionary";
import { loadDictionary } from "@/db/content";
import { db } from "@/db/db";

export function useDictionary() {
  const [dictionary, set] = useState<Dictionary | null>(null);
  useEffect(() => { let live = true; loadDictionary().then((d) => live && set(d)).catch(() => undefined); return () => { live = false; }; }, []);
  return dictionary;
}
export function useAi() {
  const [status, set] = useState<AiStatus | null>(null);
  useEffect(() => { let live = true; void aiStatus().then((s) => live && set(s)); return () => { live = false; }; }, []);
  return status;
}
/** Niveauangabe für die KI, aus dem tatsächlichen Wortschatz statt aus einer Selbsteinschätzung. */
export async function levelText() {
  const known = (await db.words.where("status").equals("angenommen").count()) + (await db.cards.where("id").above("").filter((c) => c.state === 2).count());
  const cefr = known < 700 ? "A1" : known < 1500 ? "A2" : known < 2700 ? "B1" : "B1 bis B2";
  // Auf Hunderter gerundet, damit der Cache nicht bei jedem neuen Wort verfällt.
  return `${cefr}, rund ${Math.round(known / 100) * 100} Wörter`;
}
