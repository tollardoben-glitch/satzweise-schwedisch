const WORD = /\p{L}+(?:[-:]\p{L}+)*/gu;

export type Token = { text: string; word: boolean };
export const words = (s: string): string[] => s.match(WORD) ?? [];
export function tokenize(s: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of s.matchAll(WORD)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), word: false });
    out.push({ text: m[0], word: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), word: false });
  return out;
}
/** Zerlegt einen Satz um die Lücke herum. */
export function cloze(sentence: string, form: string): { before: string; after: string } | null {
  for (const m of sentence.matchAll(WORD))
    if (m[0] === form) return { before: sentence.slice(0, m.index), after: sentence.slice(m.index + form.length) };
  return null;
}
/** Der Satz, in dem ein Wort eines längeren Textes steht. */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+|\n+/u).map((s) => s.trim()).filter(Boolean);
}
