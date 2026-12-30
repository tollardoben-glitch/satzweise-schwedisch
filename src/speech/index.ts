/** Schnittstellen, hinter denen später auch ein Serverdienst stehen kann. */
export interface Speaker {
  available(): Promise<boolean>;
  /** Löst auf, sobald die Ausgabe fertig oder abgebrochen ist. */
  speak(text: string, rate?: number): Promise<void>;
  stop(): void;
}
export interface Listener {
  available(): boolean;
  listen(): Promise<string>;
  stop(): void;
}
export class SpeechError extends Error {}

class WebSpeaker implements Speaker {
  private voice: Promise<SpeechSynthesisVoice | null> | null = null;
  private find(): Promise<SpeechSynthesisVoice | null> {
    if (typeof speechSynthesis === "undefined") return Promise.resolve(null);
    const pick = () => speechSynthesis.getVoices().filter((v) => /^sv([-_]|$)/i.test(v.lang)).sort((a, b) => Number(b.localService) - Number(a.localService))[0] ?? null;
    this.voice ??= new Promise((resolve) => {
      if (speechSynthesis.getVoices().length) return resolve(pick());
      // Chrome lädt Stimmen verzögert, manche Browser melden gar nichts.
      const done = () => { clearTimeout(timer); speechSynthesis.removeEventListener("voiceschanged", done); resolve(pick()); };
      const timer = setTimeout(done, 1500);
      speechSynthesis.addEventListener("voiceschanged", done);
    });
    return this.voice;
  }
  available = async () => (await this.find()) !== null;
  async speak(text: string, rate = 0.9) {
    const voice = await this.find();
    if (!voice) return;
    speechSynthesis.cancel();
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      Object.assign(u, { voice, lang: voice.lang, rate, onend: () => resolve(), onerror: () => resolve() });
      speechSynthesis.speak(u);
    });
  }
  stop = () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); };
}

type Recognition = {
  lang: string; interimResults: boolean; maxAlternatives: number; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
};
class WebListener implements Listener {
  private current: Recognition | null = null;
  private ctor(): (new () => Recognition) | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  }
  available = () => this.ctor() !== null;
  listen(): Promise<string> {
    const Ctor = this.ctor();
    if (!Ctor) return Promise.reject(new SpeechError("Dieser Browser erkennt keine Sprache. Bitte tippen."));
    this.current?.abort();
    return new Promise((resolve, reject) => {
      const r = new Ctor();
      this.current = r;
      Object.assign(r, { lang: "sv-SE", interimResults: false, maxAlternatives: 1 });
      let text = "", error = "";
      r.onresult = (e) => { text = Array.from(e.results, (x) => x[0].transcript).join(" ").trim(); };
      r.onerror = (e) => { error = e.error; };
      r.onend = () => {
        if (text) return resolve(text);
        const denied = error === "not-allowed" || error === "service-not-allowed";
        reject(new SpeechError(denied ? "Das Mikrofon ist nicht freigegeben. Du kannst stattdessen tippen." : "Nichts verstanden. Versuch es nochmals oder tippe."));
      };
      r.start();
    });
  }
  stop = () => this.current?.stop();
}
export const speaker: Speaker = new WebSpeaker();
export const listener: Listener = new WebListener();
