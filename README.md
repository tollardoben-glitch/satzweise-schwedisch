# Satzweise Schwedisch

Schwedisch lernen für Deutschsprachige: Wörter in ganzen Sätzen, getippt statt angeklickt, wiederholt nach FSRS. Installierbare Web-App, Lernstand lokal im Browser, offline nutzbar, KI optional.

## Installation

Voraussetzung: Node.js 22 oder neuer.

```bash
npm ci
npm run build
npm start
```

Danach http://localhost:3000 öffnen. Für die Entwicklung `npm run dev` (ohne Service Worker, also ohne Offline-Betrieb).

Neue Pakete am besten mit npm 11 hinzufügen (`npx npm@11 install <paket>`). npm 10 bricht dabei mit einem eigenen Fehler ab («edgesOut»), `npm ci` funktioniert mit beiden.

### Auf dem Handy

Installation, Offline-Betrieb und Mikrofon verlangen **HTTPS**. Über `http://192.168.x.x` geht das nicht. Du brauchst ein Hosting, das Next.js ausführt, oder einen HTTPS-Tunnel. Dann:

- iPhone: in Safari öffnen, Teilen, «Zum Home-Bildschirm»
- Android: in Chrome öffnen, Menü, «App installieren»

Beim ersten Öffnen braucht es eine Verbindung (rund 3 MB Kursdaten). Für das Vorlesen muss auf dem Gerät eine schwedische Stimme installiert sein. Die App zeigt in den Einstellungen, ob sie eine findet.

## KI einrichten (optional)

```bash
cp .env.example .env
```

`AI_API_KEY` und `APP_ACCESS_CODE` ausfüllen, Server neu starten, den Code in der App unter Einstellungen eingeben. Ohne Zugangscode bleibt die KI gesperrt, damit niemand auf deine Kosten Anfragen stellt.

Setze zusätzlich ein Ausgabenlimit im Konto deines Anbieters. Der Tageszähler der App lebt im Arbeitsspeicher und beginnt nach jedem Neustart von vorn.

| Mit KI zusätzlich | Ohne KI |
|---|---|
| Gespräche mit Rückblick | Übersetzen, Nachsprechen und Diktat in jeder Session |
| Korrektur freier Texte | Vergleich mit Musterlösung, grobe Einordnung der Fehler |
| Worterklärung im Satz | Wörterbuch mit rund 12'700 Grundformen |
| Neue Übungen zu Fehlermustern | Eigene fehlerhafte Sätze verbessern |

Standardmodell ist `claude-opus-5-6` (Anthropic speichert dabei Anfragen 30 Tage). Günstiger wird es zum Beispiel mit `AI_MODEL=claude-sonnet-5-6`. Andere Anbieter: `AI_PROVIDER=openai-compatible` mit `AI_BASE_URL` und `AI_MODEL`. Ein ganz neuer Anbieter implementiert `LlmProvider` in `src/ai/provider.ts`.

## So arbeitet die App

- **Session:** 60 % der Zeit für Karten, der Rest für Text und eigene Produktion. Sind viele Karten fällig, kommen weniger oder keine neuen Wörter.
- **Bewertung:** aus der getippten Antwort abgeleitet, immer änderbar. Synonyme geben einen zweiten Versuch, Tippfehler zählen nicht als Fehler.
- **Sicher beherrscht:** FSRS-Stabilität ab 21 Tagen und letzte Antwort richtig.
- **Behaltensquote:** nur Abrufe mindestens einen Tag nach dem letzten Mal.
- **Einstufung:** schätzt Lesewortschatz, kein CEFR-Niveau. Zwei angenommene Wörter pro Session werden nachgeprüft.
- **Texte:** ab 95 % bekannten Wörtern, notfalls ab 85 %, sonst einzelne verständliche Sätze.

## Datenschutz

Lernstand, Texte und Zugangscode liegen nur im Browser. An den Server und den KI-Anbieter geht nur, was du an eine KI-Funktion schickst. Die Spracherkennung des Browsers kann Ton an dessen Hersteller senden. **Löschst du die Browserdaten, ist der Lernstand weg.** Exportiere ihn regelmässig unter Einstellungen.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

Der Browser-Test spielt ganze Sessions auf einem emulierten Handy durch, auch offline und mit simulierter KI. Er braucht Playwright und einen fertigen Build:

```bash
npx npm@11 install -D playwright && npx playwright install chromium
npm run build && npm run e2e
```

## Aufbau

```
src/core/      Lernlogik ohne Browser und Datenbank
src/db/        Dexie, Lernstand, Import und Export
src/ai/        Anbieter, Prompts, Zod-Schemas, Retry, Kosten
src/speech/    Sprachausgabe und Spracherkennung hinter Interfaces
src/app/       Seiten und API
public/content fertige Kursdaten
scripts/       baut die Kursdaten
```

## Kursdaten neu bauen

Nur nötig, wenn du den Kurs ändern willst. Texte stehen in `scripts/texts-sv.txt`, geprüfte Funktionswörter in `scripts/manual-words.json`.

Rohdaten in einen Ordner legen:

| Datei | Quelle |
|---|---|
| `sv.txt` | hermitdave/FrequencyWords, `content/2018/sv/sv_50k.txt` |
| `entries_sv`, `senses_sv`, `forms_sv` (je `.parquet`) | Hugging Face `jake-anto/wiktionary`, Partition `sv` |
| `translations_part_en_data_0.parquet` | gleicher Datensatz, `translations/part=en` |
| `ensv.parquet`, `ende.parquet` | Hugging Face `sentence-transformers/parallel-sentences-tatoeba` |
| `desv_wecover_*.parquet` | Hugging Face `wecover/OPUS_Tatoeba`, `Tatoeba/de-sv` |
| `desv_Helsinki_*.parquet` | Hugging Face `Helsinki-NLP/tatoeba_mt_train`, `deu-swe/test` |

```bash
pip install duckdb simplemma pyarrow
python scripts/build-content.py ROHDATEN && python scripts/build-texts.py
```

Danach `CONTENT_VERSION` in `src/db/content.ts` erhöhen. Lernstände bleiben erhalten.

## Grenzen

- Der Kurs umfasst knapp 2'900 Wörter, das trägt ungefähr bis B1. Danach wächst der Wortschatz über eigene Texte im Reader.
- Rund 1'250 seltenere Wörter haben nur einen Beispielsatz.
- Ein Teil der deutschen Übersetzungen ist über Englisch verknüpft. Vereinzelt stimmt darum die Anrede (du, ihr, Sie) nicht genau.
- Die 40 Lesetexte sind mit KI geschrieben und automatisch gegen das Wörterbuch geprüft, nicht von Muttersprachlern.

## Lizenzen der Inhalte

Sätze: [Tatoeba](https://tatoeba.org), CC BY 2.0. Übersetzungen und Formen: [Wiktionary](https://en.wiktionary.org), CC BY-SA 4.0. Häufigkeit: [FrequencyWords](https://github.com/hermitdave/FrequencyWords), CC BY-SA 4.0. Die daraus gebauten Wortdaten in `public/content` stehen damit ebenfalls unter CC BY-SA 4.0. Schrift: Atkinson Hyperlegible Next, SIL OFL.
