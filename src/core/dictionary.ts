export type Entry = { lemma: string; pos: string; article: string | null; de: string[]; forms: string[] };
export type RawDictionary = { lemmas: [string, string, string | null, string[], string[]][]; forms: Record<string, number> };

export class Dictionary {
  private byLemma = new Map<string, number>();
  constructor(private raw: RawDictionary) {
    raw.lemmas.forEach((l, i) => this.byLemma.set(l[0], i));
  }
  private entry(i: number): Entry {
    const [lemma, pos, article, de, forms] = this.raw.lemmas[i];
    return { lemma, pos, article, de, forms };
  }
  /** Flektierte Form zuerst: «är» soll zu «vara» führen. */
  lookup(form: string): Entry | null {
    const f = form.toLowerCase();
    const i = Object.hasOwn(this.raw.forms, f) ? this.raw.forms[f] : this.byLemma.get(f);
    return i === undefined ? null : this.entry(i);
  }
  lemma = (form: string): string | null => this.lookup(form)?.lemma ?? null;
  /** Schwedische Zusammensetzungen: «barnvagn» = «barn» + «vagn», auch mit Fugen-s. */
  compound(form: string): Entry[] | null {
    const f = form.toLowerCase();
    for (let i = f.length - 3; i >= 3; i--) {
      const head = this.lookup(f.slice(i));
      if (!head || head.lemma.length < 3) continue;
      const first = f.slice(0, i);
      const part = this.lookup(first) ?? (first.endsWith("s") && first.length > 3 ? this.lookup(first.slice(0, -1)) : null);
      if (part && part.lemma.length >= 3) return [part, head];
    }
    return null;
  }
}
