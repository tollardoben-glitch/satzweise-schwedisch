// Voraussetzung: `npm run build`. Startet eigene Server, siehe README.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { startFakeLlm } from "./fake-llm.mjs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const axe = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const servers = [];
async function serve(port, env = {}) {
  const p = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env: { ...process.env, AI_API_KEY: "", ...env }, stdio: "ignore" });
  servers.push(p);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://localhost:${port}/`)).ok) return p; } catch { /* startet noch */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error("Server startet nicht");
}
const problems = [];
function watch(page, name) {
  page.on("console", (m) => { // «Failed to fetch RSC» ist offline erwartet: Next wechselt dann auf eine volle Navigation, die der Service Worker bedient.
    if (m.type() === "error" && !/Failed to load resource|Failed to fetch RSC payload|ERR_INTERNET/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
}
const shot = (page, n) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${n}.png` }) : null);
async function a11y(page, where) {
  await page.evaluate(axe);
  const r = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }));
  for (const v of r.violations) problems.push(`WCAG ${where}: ${v.id} ${v.nodes[0].html.slice(0, 140)}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (wide) problems.push(`Breite ${where}: horizontales Scrollen`);
}
/** Liest direkt aus der IndexedDB der App, um die richtige Antwort zu kennen. */
const dbGet = (page, store, key) => page.evaluate(([s, k]) => new Promise((res, rej) => {
  const o = indexedDB.open("satzweise");
  o.onsuccess = () => { const t = o.result.transaction(s).objectStore(s); const q = k === null ? t.getAll() : t.get(k); q.onsuccess = () => { o.result.close(); res(q.result); }; q.onerror = () => rej(q.error); };
}), [store, key]);
const courses = new WeakMap();
async function course(page) {
  if (!courses.has(page)) courses.set(page, { sentences: await dbGet(page, "sentences", null), words: await dbGet(page, "words", null) });
  return courses.get(page);
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function expected(page) {
  const line = await page.locator("p.satz").innerText(), { sentences, words } = await course(page);
  const label = await page.locator("p.satz input").getAttribute("aria-label");
  const byId = new Map(sentences.map((s) => [s.id, s.sv]));
  const clean = (s) => s.replace(/\s+/g, "");
  for (const w of words) if (label === `Fehlendes Wort: ${w.de.join(", ")}`) for (const [id, form] of w.sentences) {
    const sv = byId.get(id);
    if (sv && clean(sv).length === clean(line).length + form.length && clean(sv).replace(form, "") === clean(line)) return form;
  }
  throw new Error(`Keine Lösung für: ${line} (${label})`);
}
async function cards(page, { stopAfter = Infinity, wrongEvery = 5 } = {}) {
  const seen = { ask: 0, intro: 0 };
  for (let i = 0; i < 200 && seen.ask < stopAfter; i++) {
    const kind = await Promise.race([
      page.getByText("Neues Wort. Was bedeutet es hier?").waitFor().then(() => "intro"),
      page.locator("p.satz input").waitFor().then(() => "ask"),
      page.locator("header").getByText(/^(Text|Eigene Fehler|Selber sprechen)/).waitFor().then(() => "end"),
      page.getByRole("heading", { name: "Geschafft für heute" }).waitFor().then(() => "end"),
    ]);
    if (kind === "end") break;
    const pos = await page.locator("header span").first().innerText();
    if (kind === "intro") {
      if (seen.intro++ === 0) { await shot(page, "2-neues-wort"); await a11y(page, "Neues Wort"); }
      await page.locator("section .grid button").first().click();
    } else {
      const form = await expected(page);
      if (seen.ask === 0) { await shot(page, "3-karte"); await a11y(page, "Karte"); }
      if (++seen.ask % wrongEvery === 0) await button(page, "Weiss nicht").click();
      else { await page.locator("p.satz input").fill(form); await page.keyboard.press("Enter"); await page.getByText("Richtig.", { exact: true }).waitFor(); }
      if (seen.ask === 1) { await shot(page, "4-antwort"); await a11y(page, "Antwort"); }
    }
    await button(page, "Weiter").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction((p) => document.querySelector("header span")?.textContent !== p, pos).catch(() => {});
  }
  return seen;
}
async function finishSession(page) {
  const steps = [];
  for (let i = 0; i < 60; i++) {
    if (await page.getByRole("heading", { name: "Geschafft für heute" }).isVisible()) return steps;
    const head = await page.locator("header span").first().innerText().catch(() => "");
    const name = head.split(/ \(|,/)[0]; if (name && steps.at(-1) !== name) steps.push(name);
    for (const n of ["Ich habe den Text gelesen", "Korrigieren", "Vergleichen", "Lösung zeigen", "Prüfen", "Weiter"]) {
      const b = button(page, n);
      if (await b.isVisible() && await b.isEnabled()) { if (steps.at(-1) !== name || n === "Vergleichen" || i % 7 === 0) await a11y(page, name); await b.click(); break; }
      if (n === "Korrigieren" && await b.isVisible()) await page.getByLabel("Dein Text").fill("I dag jag äter fisk.");
    }
    await page.waitForTimeout(120);
  }
  throw new Error("Session endet nicht");
}
const browser = await chromium.launch();
const phone = { ...devices["iPhone 13"], defaultBrowserType: undefined, locale: "de-CH" };
const log = (s) => console.log("ok  ", s);

async function withoutAi() {
  const server = await serve(3100);
  const ctx = await browser.newContext(phone), page = await ctx.newPage(); watch(page, "ohne KI"); page.setDefaultTimeout(8000);
  await page.goto("http://localhost:3100/");
  await button(page, "Einstufungstest starten").waitFor();
  await a11y(page, "Start"); await shot(page, "1-start");

  await button(page, "Einstufungstest starten").click(); await button(page, "Los").click();
  let n = 0;
  for (; n < 30; n++) {
    await Promise.race([page.getByLabel("Deutsche Bedeutung").waitFor(), page.getByRole("heading", { name: /^Du kennst etwa/ }).waitFor()]);
    if (await page.getByRole("heading", { name: /^Du kennst etwa/ }).isVisible()) break;
    const form = await page.locator("mark").innerText(), line = await page.locator("p.satz").innerText();
    const sid = (await course(page)).sentences.filter((s) => s.sv === line).map((s) => s.id);
    const w = (await course(page)).words.find((x) => x.sentences[0] && sid.includes(x.sentences[0][0]) && x.sentences[0][1] === form);
    if (w && w.rank <= 700) { await page.getByLabel("Deutsche Bedeutung").fill(w.de[0]); await button(page, "Prüfen").click(); } else await button(page, "Weiss nicht").click();
    await page.waitForFunction((k) => !document.body.innerText.includes(`Wort ${k} von`), n + 1).catch(async () => { throw new Error((await page.locator("main").innerText()) + problems.join() + n + ` Einstufung hängt bei «${form}» (${w?.de})`); });
  }
  const est = Number((await page.getByRole("heading").innerText()).match(/\d+/)[0]);
  assert(est > 400 && est < 1100, `Schätzung ${est} bei tatsächlich 700`);
  await a11y(page, "Einstufung"); await shot(page, "8-einstufung");
  await button(page, "So übernehmen").click();
  log(`Einstufungstest: ${n} Wörter, schätzt ${est} bei simulierten 700`);

  await button(page, "Starten").waitFor(); await shot(page, "5-heute"); await a11y(page, "Heute");
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated");
  await button(page, "Starten").click();
  await cards(page, { stopAfter: 3 });
  const before = await page.locator("header span").first().innerText();
  await page.reload(); await page.locator("header span").first().waitFor();
  assert.equal(await page.locator("header span").first().innerText(), before);
  log("Neuladen mitten in der Session verliert nichts");

  // Offline heisst hier: Server weg UND Netz weg.
  await ctx.setOffline(true); server.kill();
  await page.goto("http://localhost:3100/"); await button(page, "Fortsetzen").click();
  const seen = await cards(page); const steps = await finishSession(page);
  assert(steps.includes("Text") && steps.includes("Selber sprechen"), steps.join());
  await shot(page, "6-fertig");
  log(`Ganze Session offline: ${seen.ask + 3} Antworten, danach ${steps.join(", ")}`);
  for (const [path, title] of [["/lesen", "Lesen"], ["/gespraech", "Gespräch"], ["/fehler", "Deine Fehler"], ["/fortschritt", "Fortschritt"], ["/einstellungen", "Einstellungen"]]) {
    await page.goto(`http://localhost:3100${path}`); await page.getByRole("heading", { name: title, exact: true }).waitFor(); await a11y(page, path); await shot(page, `7-${title.replace(/\W/g, "")}`);
  }
  await page.goto("http://localhost:3100/"); await page.getByRole("link", { name: "Fortschritt" }).click(); await page.getByRole("heading", { name: "Fortschritt" }).waitFor();
  log("Alle Seiten und die Navigation laufen offline");

  await page.goto("http://localhost:3100/lesen"); await button(page, "Eigenen Text einfügen").click();
  await page.getByLabel("Titel").fill("Test"); await page.getByLabel("Schwedischer Text").fill("Ostkakan smakar gott. Vi köpte en vattenkokare i affären.");
  await button(page, "Speichern und lesen").click(); await button(page, "affären").click();
  await page.getByRole("heading", { name: "en affär" }).waitFor(); assert.equal(await page.evaluate(() => Math.round(document.querySelector("aside").getBoundingClientRect().bottom - innerHeight)), 0); await shot(page, "9-reader"); await a11y(page, "Reader");
  await button(page, "Schliessen").click(); await button(page, "vattenkokare").click();
  const own = page.getByLabel("Eigene Übersetzung"); if (await own.isVisible()) await own.fill("der Wasserkocher");
  await button(page, "Als Karte speichern").click(); await page.getByText("Gespeichert.").waitFor();
  assert((await dbGet(page, "words", "sv:vattenkokare"))?.rank === 0);
  log("Reader: Wort nachgeschlagen und als Karte gespeichert");

  await page.goto("http://localhost:3100/einstellungen");
  const [dl] = await Promise.all([page.waitForEvent("download"), button(page, "Exportieren").click()]);
  const file = await dl.path(), count = (await dbGet(page, "cards", null)).length;
  await page.getByLabel("Darstellung").selectOption("dark");
  for (const p of ["/", "/lesen", "/fehler", "/fortschritt", "/einstellungen"]) { await page.goto(`http://localhost:3100${p}`); await page.getByRole("heading").first().waitFor(); assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark"); await a11y(page, `dunkel ${p}`); }
  await shot(page, "10-dunkel");
  log("Dunkelmodus ohne WCAG-Befund");
  return { file, count };
}

async function withAi({ file, count }) {
  const llm = await startFakeLlm(3190);
  await serve(3101, { AI_API_KEY: "test", AI_PROVIDER: "openai-compatible", AI_BASE_URL: "http://127.0.0.1:3190", AI_MODEL: "test", AI_PRICE_INPUT: "4", AI_PRICE_OUTPUT: "20", APP_ACCESS_CODE: "geheim ä" });
  const ctx = await browser.newContext(phone);
  await ctx.addInitScript(() => {
    Object.defineProperty(speechSynthesis, "getVoices", { value: () => [{ lang: "sv-SE", name: "Test", localService: true }] });
    Object.defineProperty(speechSynthesis, "speak", { value: (u) => setTimeout(() => u.onend?.(), 5) });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onresult?.({ results: [[{ transcript: "jag vill ha kaffe" }]] }); this.onend?.(); }, 20); } stop() {} abort() {} };
  });
  const page = await ctx.newPage(); watch(page, "mit KI"); page.setDefaultTimeout(8000);
  await page.goto("http://localhost:3101/einstellungen");
  await page.locator('input[type="file"]').setInputFiles(file); await button(page, "Ersetzen").click();
  await page.getByText("Lernstand wiederhergestellt.").waitFor();
  assert.equal((await dbGet(page, "cards", null)).length, count);
  log(`Export und Import auf ein zweites Gerät: ${count} Karten`);

  await page.goto("http://localhost:3101/gespraech"); await button(page, "Im Café bestellen").click();
  await button(page, "Sprechen").click(); await page.waitForFunction(() => document.querySelector("textarea").value === "jag vill ha kaffe");
  await button(page, "Senden").click(); await page.getByText("Der Zugangscode stimmt nicht").waitFor();
  assert.equal(await page.getByLabel("Deine Antwort").inputValue(), "jag vill ha kaffe"); assert.equal(llm.state.calls, 0);
  await page.goto("http://localhost:3101/einstellungen"); await page.getByLabel("Zugangscode").fill("geheim ä"); await button(page, "Code speichern").click();
  log("Falscher Zugangscode wird abgewiesen, der Satz bleibt stehen");

  await page.goto("http://localhost:3101/gespraech"); await button(page, "Im Café bestellen").click();
  await page.getByLabel("Deine Antwort").fill("I dag jag äter fisk."); await button(page, "Senden").click();
  await page.getByText("Vad vill du dricka till?").waitFor(); assert.equal(llm.state.calls, 2);
  await shot(page, "11-gespraech"); await a11y(page, "Gespräch");
  await button(page, "Abschliessen").click(); await page.getByRole("heading", { name: "Rückblick" }).waitFor();
  await page.getByText("KI-Kosten dieses Gesprächs: 0.02 USD").waitFor(); await shot(page, "12-rueckblick"); await a11y(page, "Rückblick");
  await button(page, "Sätze selbst verbessern").click(); await page.getByLabel("Satz verbessern").fill("I dag äter jag fisk."); await button(page, "Prüfen").click(); await page.getByText("Richtig verbessert.").waitFor();
  assert((await dbGet(page, "errors", null)).some((e) => e.origin === "gespräch" && e.type === "Satzbau"));
  log("KI-Gespräch: Retry nach kaputter Antwort, Rückblick, Kosten, Fehlerprofil");
  await page.goto("http://localhost:3101/fehler"); await button(page, "Neue Übungen zu diesen Mustern").click(); await page.getByRole("heading", { name: "Verbessere den Satz" }).waitFor();
  log("Übungen aus dem Fehlerprofil erzeugt");
  llm.close();
}
async function beginner() {
  await serve(3102);
  const page = await (await browser.newContext(phone)).newPage(); watch(page, "Anfang"); page.setDefaultTimeout(8000);
  await page.goto("http://localhost:3102/"); await button(page, "Ich fange bei null an").click(); await button(page, "Starten").click();
  const first = await cards(page, { wrongEvery: 4 }); await finishSession(page);
  assert.equal(first.intro, 8);
  const all = await dbGet(page, "cards", null);
  assert.equal(all.length, 8); assert(all.every((c) => c.state === 2 && c.due > Date.now()));
  await button(page, "Zur Übersicht").click(); await page.getByRole("heading", { name: "Für heute ist alles gelernt" }).waitFor();
  // Zwei Tage später: Karten sind fällig und neue Wörter kommen dazu.
  await page.clock.setFixedTime(Date.now() + 2 * 86400000); await page.reload();
  await button(page, "Starten").click(); const second = await cards(page); await finishSession(page);
  assert(second.intro === 8 && second.ask > 16, JSON.stringify(second));
  log(`Anfang bei null: Tag 1 mit ${first.ask}, Tag 3 mit ${second.ask} Antworten`);
}
try {
  // Unabhängige Abläufe parallel, jeder mit eigenem Server und eigenem Browserprofil.
  const only = process.argv[2];
  const jobs = [only !== "kurs" && beginner(), only !== "anfang" && withoutAi().then(withAi)];
  const failed = (await Promise.allSettled(jobs)).filter((r) => r.status === "rejected");
  if (failed.length) throw failed[0].reason;
  if (problems.length) { console.error([...new Set(problems)].join("\n")); throw new Error(`${new Set(problems).size} Befunde`); }
  log("Keine Konsolenfehler, keine WCAG-Befunde, kein horizontales Scrollen");
} finally { await browser.close(); for (const s of servers) s.kill(); }
