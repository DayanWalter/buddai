# BuddAI — Code-Review

**Datum (Erstreview):** 08.12.2026  
**Datum (Zweitprüfung):** 08.12.2026  
**Scope:** gesamtes Repository (`app/`, `components/`, `lib/`, `db/`, `scripts/`)  
**Basis-Commit:** `c945a8d`  
**Reviewer (Erstreview):** AI-Code-Review  
**Zweitprüfung / Kommentar & Ergänzung:** Auto (Cursor Agent) — Findings CR-01–CR-24 gegen den aktuellen Code verifiziert; Nuancen, Schweregrad-Korrekturen und neue Findings CR-25–CR-30 ergänzt.

> **Lesehinweis:** Abschnitte und Findings des Erstreviews bleiben erhalten.
> Blöcke mit **`Zweitprüfung (Auto)`** sind nachträgliche Kommentare (bestätigen /
> widersprechen / nuancieren). **Abschnitt 2b** enthält ausschließlich neue Findings
> der Zweitprüfung.

---

## 1. Zusammenfassung

Die Codebase ist kompakt, sauber getrennt und für ein MVP überdurchschnittlich gut
strukturiert. Build, TypeScript (strict) und ESLint laufen ohne Fehler durch. Die
gefundenen Punkte sind daher überwiegend **logische Fehler, Betriebs-/Datenschutz-
Themen und Performance**, keine Compile- oder Typfehler.

> **Zweitprüfung (Auto):** Gesamturteil bestätigt. Fast alle Erstreview-Findings
> halten am Code stand — keines ist falsch. Wichtigste Korrekturen: **CR-02** als
> 🔴 Hoch übertrieben (kosmetisch); **CR-04** Memory-Leak auf Vercel weniger
> dramatisch als XFF-Spoofing; **CR-07** unterschätzt das gemeinsame Embed-Retry-
> Budget (~270 s); **CR-15** nur teilweise. Zusätzlich fehlen Auth-/Ops-Themen
> (beliebiger `buddyId`, zu breiter Soft-Restart, kein Disconnect-Cancel) — siehe
> CR-25–CR-30.

### Tooling-Status

| Check | Ergebnis |
|-------|----------|
| `npx tsc --noEmit` | ✅ 0 Fehler (strict) |
| `npx eslint` | ✅ 0 Errors, 2 Warnings |
| `npx next build` | ✅ erfolgreich (Next.js 16.4.6, Turbopack) |
| Retrieval-Eval (`scripts/eval-retrieval-last.json`) | ✅ 44/44 Cases grün (Stand 05.12.2026) |

> **Zweitprüfung (Auto):** Tooling-Status nicht erneut voll durchlaufen; ESLint-
> Warnings und CR-01-Reproduktion unabhängig bestätigt (siehe Anhang).

### Findings-Übersicht

| ID | Schwere (Erst) | Titel | Datei | Zweitprüfung |
|----|----------------|-------|-------|--------------|
| CR-01 | 🔴 Hoch | Kurze neue Fragen werden als Follow-up fehlklassifiziert | `lib/search.ts` | ✅ bestätigt |
| CR-02 | 🔴 Hoch → **🟠 Mittel** | Font-Wiring kaputt (Geist wird nie angewendet) | `app/globals.css`, `app/layout.tsx` | ✅ bestätigt, Schwere ↓ |
| CR-03 | 🔴 Hoch | Model-Fallback kann gestreamten Text duplizieren | `lib/chat.ts` | ✅ bestätigt |
| CR-04 | 🔴 Hoch | Rate-Limit auf Vercel unwirksam + Memory-Leak | `lib/rate-limit.ts` | ✅ bestätigt, Nuance |
| CR-05 | 🔴 Hoch | Voller Chat-/Transkript-Payload wird in Produktion geloggt | `app/api/chat/route.ts` | ✅ bestätigt |
| CR-06 | 🟠 Mittel | Ungültige Requests liefern 500 statt 400 | `app/api/chat/route.ts` | ✅ bestätigt |
| CR-07 | 🟠 Mittel | Kein `maxDuration` – Arbeit passiert vor dem Stream | `app/api/chat/route.ts` | ✅ bestätigt, unterschätzt |
| CR-08 | 🟠 Mittel | N+1/sequenzielle DB-Roundtrips | `lib/ingest/store.ts`, `lib/search.ts` | ✅ bestätigt |
| CR-09 | 🟠 Mittel | Lexikalische Suche: Akronyme als Substring-Matches | `lib/search.ts` | ✅ bestätigt |
| CR-10 | 🟠 Mittel | Lexical Recall nicht multilingual | `lib/search.ts` | ✅ bestätigt |
| CR-11 | 🟠 Mittel | Ingest nicht crash-sicher / nicht transaktional | `lib/ingest/ingest.ts`, `lib/ingest/store.ts` | ✅ bestätigt, Nuance |
| CR-12 | 🟠 Mittel | `db-migrate`-SQL-Splitter fragil | `scripts/db-migrate.ts` | ✅ bestätigt (latent) |
| CR-13 | 🟠 Mittel | Eval-Test prüft echte Multi-Turn-Kette nicht | `scripts/eval-chat-followup.ts` | ✅ bestätigt |
| CR-14 | 🟠 Mittel | Client ohne Abort/Cleanup | `components/chat-panel.tsx` | ✅ bestätigt |
| CR-15 | 🟠 Mittel | Fehlerpfad hinterlässt inkonsistenten Chat-State | `components/chat-panel.tsx` | ⚠️ teilweise |
| CR-16 | 🟡 Niedrig | Avatar rendert Icon nie | `components/chat-panel.tsx` | ✅ bestätigt |
| CR-17 | 🟡 Niedrig | Fehlertyp über String-Match + internes Leak | `app/api/buddies/system/route.ts` | ✅ bestätigt |
| CR-18 | 🟡 Niedrig | Doppelte Typdefinitionen (Client/Server) | `components/chat-panel.tsx`, `lib/buddies.ts` | ✅ bestätigt |
| CR-19 | 🟡 Niedrig | Unschöner Event-Cast im `onKeyDown` | `components/chat-panel.tsx` | ✅ bestätigt |
| CR-20 | 🟡 Niedrig | Toter Code / ungenutzte Exporte & Dependencies | mehrere | ✅ bestätigt |
| CR-21 | 🟡 Niedrig | Zwei `cn`-Implementierungen parallel | `lib/utils.ts`, `components/ui/*` | ✅ bestätigt |
| CR-22 | 🟡 Niedrig | Robusteres Embed-Error-Handling + Client-Singleton | `lib/embed.ts`, `lib/chat.ts` | ⚠️ teilweise |
| CR-23 | 🟡 Niedrig | `.txt`-Transcript-Loader praktisch tot, Repo-Bloat | `lib/ingest/transcript.ts`, `data/` | ⚠️ teilweise |
| CR-24 | 🟡 Niedrig | Modell-IDs werden nicht validiert | `lib/chat.ts`, `lib/embed.ts` | ✅ bestätigt |
| **CR-25** | **🔴 Hoch** | **Beliebiger `buddyId` ohne Auth/Ownership** | `app/api/chat/route.ts` | **neu (Auto)** |
| **CR-26** | **🟠 Mittel** | **`isExpiredInteractionError` zu breit** | `lib/chat.ts` | **neu (Auto)** |
| **CR-27** | **🟠 Mittel** | **Embed-Retry-Budget am Chat-Pfad (~270 s)** | `lib/embed.ts` | **neu (Auto)** |
| **CR-28** | **🟠 Mittel** | **Kein Server-Cancel bei Client-Disconnect** | `app/api/chat/route.ts` | **neu (Auto)** |
| **CR-29** | **🟡 Niedrig** | **Rate-Limit vor Body-Validierung verbraucht** | `app/api/chat/route.ts` | **neu (Auto)** |
| **CR-30** | **🟡 Niedrig** | **Unindexierte lexical `LIKE`-Scans** | `lib/search.ts` | **neu (Auto)** |

---

## 2. Detail-Findings (Erstreview + Kommentar)

### CR-01 🔴 Kurze neue Fragen werden als Follow-up fehlklassifiziert

**Datei:** `lib/search.ts:101-102` (Wirkung in `app/api/chat/route.ts:137-144`)

```ts
const words = m.split(/\s+/).filter(Boolean);
if (words.length <= 3 && m.length <= 24) return true;
```

**Problem**
`isContinuingFollowUp()` behandelt **jede** Nachricht mit höchstens drei Wörtern
und max. 24 Zeichen als themenfortführend. Verifiziert mit dem tatsächlichen Code:

```
"What is LTV?"  → true
"What is CAC?"  → true
"What is SaaS?" → true
"What is AI?"   → true
```

Sobald die vorherige Assistant-Antwort `sources` (also `priorChunkIds`) hatte,
greift in `app/api/chat/route.ts:139-144` der **Reuse-Modus**: Die Chunks der
vorherigen Antwort werden als Kontext geladen, obwohl der Nutzer ein neues Thema
aufmacht. Die Antwort wird dann aus unpassenden Transkriptstellen generiert.

Warum die Evals das nicht finden: Im Case `saas` (`scripts/eval-retrieval.ts:56-60`)
ist es der **erste** Turn, es gibt also noch keine `priorChunkIds` – der Fehler
tritt nur im laufenden Chat auf.

**Impact**
Falsche Antworten bei kurzen Themenwechseln (LTV, CAC, SaaS, AI, ROI …) – genau
die Art von Fragen, für die ein RAG-Buddy genutzt wird. Schwer zu debuggen, weil
die Antwort plausibel klingt.

**Empfehlung**
Nicht pauschal auf Wortanzahl prüfen, sondern nur auf echte Anaphern/Acks:

```ts
// Pseudocode
if (words.length <= 3) {
  if (ACKNOWLEDGEMENTS.has(lower)) return true;           // yes/no/ok/…
  if (ANAPHORA.test(lower)) return true;                  // "why is that", "tell me more"…
  if (queryTerms(m).length === 0) return true;            // reine Füllwörter
  return false;                                           // "What is LTV?" → neues Thema
}
```

Zusätzlich im Chat-Route: Reuse nur, wenn die neue Nachricht keine neuen
Content-Terms enthält, die nicht schon im vorherigen Topic vorkamen.

**Testbedarf**
Neue Eval-Cases mit gesetztem `priorChunkIds`:
`"What is LTV?"` nach `"Why should I sell to rich people first?"` → `expectReuse: false`.

> **Zweitprüfung (Auto):** ✅ **bestätigt** (höchste Priorität unter den
> Korrektheitsbugs). Unabhängig reproduziert: LTV/CAC/SaaS/AI → `true`, längere
> neue Frage → `false`. Empfehlung (Anaphern/Acks statt pauschaler Wortanzahl)
> ist sinnvoll; Content-Term-Diff gegen vorheriges Topic zusätzlich sinnvoll.

---

### CR-02 🔴 Font-Wiring kaputt (Geist wird nie angewendet)

**Dateien:** `app/globals.css:10-12`, `app/layout.tsx:6,11`

`app/layout.tsx` lädt die Fonts unter eigenen Variablennamen:

```tsx
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
```

`app/globals.css` verweist aber auf sich selbst:

```css
@theme inline {
  --font-sans: var(--font-sans);      /* Selbstreferenz */
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-sans);
}
```

**Nachweis**
Im gebauten CSS steht tatsächlich:

```css
--font-sans:var(--font-sans);
```

Ein zyklischer `var()`-Verweis ist „invalid at computed-value time“. `font-sans`
fällt damit auf den Browser-Default zurück (meist Times/serif). `--font-geist-sans`
wird **nirgends** referenziert.

**Impact**
Die App rendert nicht in Geist. Optisch fällt das sofort auf, ist aber leicht zu
übersehen, weil es keinen Fehler wirft.

**Empfehlung**

```css
@theme inline {
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-geist-sans);
}
```

Alternative: Im Layout `variable: "--font-sans"` setzen und die Theme-Zeile
unverändert lassen.

> **Zweitprüfung (Auto):** ✅ **bestätigt**, aber Schwere **🔴 → 🟠 Mittel**
> (besser 🟡 für MVP-Korrektheit). Klarer Bug und 1-Zeilen-Fix — Quick Win bleibt.
> Keine falschen Antworten, keine Kosten, kein Datenschutz. Als „Hoch“ relativ
> zu CR-01/CR-03/CR-05 übertrieben.

---

### CR-03 🔴 Model-Fallback kann gestreamten Text duplizieren

**Datei:** `lib/chat.ts:244-277` (Kommentar `:231-234`)

```ts
const result = await consumeInteractionStream(stream, opts.onDelta);
```

`consumeInteractionStream` ruft `onDelta` **während** des Streams auf. Wirft der
Stream danach einen transienten Fehler, landet er im `catch` von `openAndConsume`:

```ts
} catch (err) {
  lastErr = err;
  if (err instanceof ChatUpstreamError && isTransientGeminiError(err)) continue;
  if (isTransientGeminiError(err)) continue;
  throw err;
}
```

Das `continue` springt zum nächsten Modell → der neue Stream schickt die komplette
Antwort **erneut** an den Client. Der Client hängt sie per `onDelta` an den bereits
angezeigten Text an (`components/chat-panel.tsx:302-310`), d. h. doppelte/vermischte
Antwort. Der Kommentar in `lib/chat.ts` behauptet „mid-stream errors throw“, was
nicht der Realität entspricht.

**Impact**
Sichtbar duplizierter oder abgeschnittener Text bei transienten Fehlern mitten im
Stream (z. B. Gemini-Event `error` mit „high demand“, das `isTransientGeminiError`
als transient erkennt).

**Empfehlung**

```ts
let sawDelta = false;
const onDelta = (text: string) => { sawDelta = true; opts.onDelta(text); };

// im catch:
if (sawDelta) throw err; // kein Modellwechsel mehr nach erstem Token
```

Falls ein Wechsel nach Teil-Output gewünscht ist, muss der Client ein explizites
`reset`/`restart`-Event bekommen und den bisherigen Text verwerfen.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. `consumeInteractionStream` wirft bei
> `event_type === "error"` einen `ChatUpstreamError`; `isTransientGeminiError`
> matched u. a. „high demand“ / 429 / 503 in der Message — dann `continue` nach
> bereits gesendeten Deltas. Kommentar „mid-stream errors throw“ ist irreführend:
> sie werfen aus dem Consumer, werden aber im Fallback-Loop gefangen.

---

### CR-04 🔴 Rate-Limit auf Vercel unwirksam + Memory-Leak

**Datei:** `lib/rate-limit.ts:5,29-40`

```ts
const buckets = new Map<string, Bucket>();
```

**Problem A — Wirksamkeit:** Das Limit ist pro Prozess. Auf Vercel Serverless hat
jede Function-Instanz eigene Buckets; mit Cold Starts und mehreren Instanzen ist
das effektive Limit deutlich höher als „10 Nachrichten / 60 s“.

**Problem B — Memory-Leak:** `buckets` wird nie bereinigt. Jeder neue Key (IP)
bleibt für immer in der Map. Da `clientIpFromRequest()` den `x-forwarded-for`-Header
auswertet, kann ein Angreifer mit wechselnden Header-Werten beliebig viele Keys
erzeugen → unbegrenztes Wachstum.

**Impact**
Kostenkontrolle/Abuse-Schutz greift nicht zuverlässig; langfristig Memory-Druck.
Im MVP dokumentiert („Enough for MVP“), für Production aber ein echtes Risiko, weil
jede Chat-Anfrage Gemini-Kosten verursacht.

**Empfehlung**
- Redis/KV-basiertes Sliding-Window (Upstash, Vercel KV, Neon-basiert).
- Mindestens: Map periodisch prunen (`setInterval`) und Key-Anzahl deckeln.
- Zusätzlich Gesamt-Budget/Quota pro Tag erwägen.

> **Zweitprüfung (Auto):** ✅ **bestätigt**, mit Nuance: Auf Vercel sind Instanzen
> **ephemer** — unbegrenztes Map-Wachstum ist dort weniger dramatisch als auf einem
> long-running Node-Prozess. Das größere Nebenproblem (im Erstreview nur indirekt):
> `x-forwarded-for` ist client-steuerbar → Limit trivial spoofbar. 🔴 wegen
> Kosten-/Abuse-Schutz bei Gemini-Calls weiterhin gerechtfertigt; Fokus der Fix-
> Priorität eher auf shared KV + vertrauenswürdige IP (Platform-Header) als auf
> Map-Pruning allein.

---

### CR-05 🔴 Voller Chat-/Transkript-Payload wird in Produktion geloggt

**Datei:** `app/api/chat/route.ts:23-64` (Aufruf `:164-173`)

```ts
console.log(JSON.stringify(payload, null, 2));
```

Geloggt werden u. a. die vollständige User-Nachricht (`input`), das komplette
`system_instruction` inkl. **aller Chunk-Inhalte** (`retrieved_chunks[].content`),
`buddyId` und `embedText`. Es gibt keine Environment-Prüfung – das passiert auch in
Produktion.

**Impact**
- Datenschutz: Rohe Nutzereingaben und Transkripte landen in Vercel-/Provider-Logs.
- Logvolumen und Kosten (jede Anfrage mehrere KB bis zig KB JSON).
- Bei Fehlersuche schwer lesbar, weil alles andere zugemüllt wird.

**Empfehlung**

```ts
const DEBUG_GEMINI = process.env.DEBUG_GEMINI === "1";
function logGeminiPayload(opts) {
  if (!DEBUG_GEMINI) return;
  // nur Metadaten: counts, ids, distances — keine content/input-Felder
}
```

Zusätzlich Content auf z. B. 120 Zeichen kürzen, falls Debugging nötig ist.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Kommentar sagt „Dev-visible“, Code
> ist nicht gated. Quick Win mit hohem Privacy-/Kosten-Nutzen — Sofort-Fix bleibt
> richtig priorisiert.

---

### CR-06 🟠 Ungültige Requests liefern 500 statt 400

**Datei:** `app/api/chat/route.ts:84-85` (Fallback `:237-253`)

```ts
const body = await req.json();
const message = String(body.message ?? "").trim();
```

- Ungültiges/leeres JSON → `req.json()` wirft → äußerer `catch` → **500**.
- JSON `null` → `body.message` wirft TypeError → **500**.
- `buddyId` als ungültiger String → `${buddyId}::uuid` (`:126-130`) wirft → **500**.
- `body.message` als Objekt/Array → `"[object Object]"` wird gespeichert und verarbeitet.

**Impact**
Falsche HTTP-Semantik, schwer unterscheidbare Client-/Serverfehler, unnötige
Sentry-/Log-Alarme.

**Empfehlung**
JSON-Parse separat behandeln; Body auf `typeof body === "object" && body !== null`
prüfen; `buddyId` per UUID-Regex validieren und bei ungültigem Wert 400 liefern
(oder auf System-Buddy zurückfallen). Optional: Zod-Schema für den gesamten Body.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Zusätzlich: Primitive Bodies wie `5`
> oder `"x"` fallen teils auf 400 „message required“; Objekt-Message wird wirklich
> zu `"[object Object]"` und geht an Embed/Gemini. Siehe auch CR-25 (Ownership)
> und CR-29 (Rate-Limit vor Validierung).

---

### CR-07 🟠 Kein `maxDuration` – Arbeit passiert vor dem Stream

**Datei:** `app/api/chat/route.ts` (gesamter Pre-Stream-Teil), `lib/chat.ts:143-174`

Vor dem Zurückgeben der SSE-`Response` passieren:

1. Rate-Limit
2. `chat_user_inputs`-Insert
3. ggf. `getChunksByIds`
4. `embedQuery` (Netzwerk, bis 8 Retries à 60 s in `lib/embed.ts`)
5. Vektor-Suche + bis zu 5 Lexical-Queries + bis zu 4 Neighbor-Queries
6. `streamBuddyInteraction` inkl. `withTransientRetry` (bis 2 Versuche, je bis 15 s)

Erst danach beginnt der eigentliche SSE-Stream. Es gibt kein
`export const maxDuration` in der Route.

**Impact**
- Hohe Time-to-First-Byte.
- Auf Vercel Risiko eines Function-Timeouts, bevor überhaupt gestreamt wird.
- Bei langsamen Gemini-Retries wirkt die UI lange „tot“ (nur Typing-Dots).

**Empfehlung**
- `export const maxDuration = 60;` (oder projektspezifisch) setzen.
- Retry-Budget reduzieren, bevor der Stream geöffnet wird.
- Alternativ: SSE-Response sofort öffnen und `sources`/`delta` erst danach senden.

> **Zweitprüfung (Auto):** ✅ **bestätigt**, aber **unterschätzt**. Der Killer ist
> nicht nur fehlendes `maxDuration`, sondern dass `embedQuery` denselben
> `embedTexts`-Backoff wie Ingest nutzt (8 Attempts, ~270 s Sleep bei 429) — siehe
> **CR-27**. `maxDuration` allein ohne getrenntes Chat-Embed-Budget hilft wenig.
> Chat-`withTransientRetry` (~2×, max 15 s) ist dagegen klein.

---

### CR-08 🟠 N+1/sequenzielle DB-Roundtrips

**Dateien:** `lib/ingest/store.ts:70-83`, `lib/search.ts:579-605`, `lib/search.ts:248-269`

| Stelle | Muster | Auswirkung |
|--------|--------|------------|
| `replaceChunks` | ein `INSERT` pro Chunk in `for`-Loop | lange Videos (z. B. 4-h-Guide, > 1 MB JSON) → Tausende Roundtrips |
| `searchChunksByTerms` | eine Query pro Suchterm (bis 5) | 5 zusätzliche Roundtrips pro Chat-Nachricht |
| `expandChunkNeighbors` | eine Query pro Seed (bis 4) | 4 zusätzliche Roundtrips pro Chat-Nachricht |

**Impact**
Ingest dauert unnötig lange; Chat-Latenz summiert sich (Insert + Vector + 5 Lexical
+ 4 Neighbor + Update ≈ 12+ sequenzielle DB-Calls).

**Empfehlung**
- Chunks per `INSERT ... SELECT * FROM unnest($1::text[], $2::vector[], …)` batchen.
- Lexical-Suche in einer Query: `WHERE lower(content) LIKE ANY($1)` und Scoring in SQL.
- Neighbor-Ranges in einer Query mit `OR`-Bedingungen bzw. `chunk_index = ANY(...)`.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Schwere unterschiedlich: `replaceChunks`
> ist der echte Schmerz (Hunderte Chunks × Neon-HTTP-Roundtrip). Lexical/Neighbor
> sind auf 5 bzw. 4 begrenzt. Bonus: Vector- und Lexical-Suche in
> `retrieveContextChunks` sind unabhängig, werden aber sequentiell awaited.

---

### CR-09 🟠 Lexikalische Suche: Akronyme als Substring-Matches

**Datei:** `lib/search.ts:369,378-382,441`

```ts
const isAcronym = raw.length <= 4 && raw === raw.toUpperCase() && /[A-Z]/.test(raw);
...
return terms.some((t) => content.includes(t));
```

Akronyme ab 2 Zeichen werden behalten (z. B. `AI`), beim Pinning aber als
Substring geprüft. `"ai"` matcht dann `"said"`, `"again"`, `"email"`, `"available"` …
Dadurch werden in `finalizeContextHits()` beliebige Chunks als „lexical“ gepinnt
und können relevante Fenster-Chunks verdrängen.

**Impact**
Rauschender Kontext, potenziell schlechtere Antworten – besonders bei Acronym-Fragen
(AI, HR, PR, SEO …).

**Empfehlung**
Wortgrenzen verwenden (`/\bai\b/i` bzw. mit Unicode-Property-Escapes) oder beim
Pinning nur Terme mit Länge ≥ 3 zulassen und Akronyme separat behandeln.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. `searchChunksByTerms` filtert auf
> Termlänge ≥ 5 und ist vom Acronym-Fall weniger betroffen; das Pinning in
> `finalizeContextHits` / `hitMatchesQueryTerms` schon. UI-Starter-Prompts mit
> „AI“ machen das im Normalbetrieb erreichbar.

---

### CR-10 🟠 Lexical Recall nicht multilingual

**Datei:** `lib/search.ts:365`

```ts
queryText.match(/[A-Za-z0-9äöüÄÖÜß]+/g)
```

Der System-Prompt (`lib/chat.ts:27`) verlangt explizit „Reply in the same language
as the user's latest message“. Lexical Recall und Keyword-Pinning unterstützen aber
nur lateinische Zeichen inkl. Umlaute. Französische Akzente (`é`, `à`), kyrillisch,
griechisch, türkische Sonderzeichen etc. fallen komplett raus.

**Impact**
Nicht-englische/deutsche Fragen verlieren die Hälfte der Retrieval-Strategie
(Lexical-Pinning), was zu schlechteren Quellen führt – obwohl die Antwortsprache
funktioniert.

**Empfehlung**

```ts
queryText.match(/[\p{L}\p{N}]+/gu)
```

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Deutsche Umlaute sind bewusst drin —
> gebrochen sind vor allem andere Sprachen. Vector-Retrieval (Gemini) bleibt
> multilingual; nur die lexikalische Hälfte degradiert. Stopwords/Follow-up-
> Patterns sind überwiegend Englisch (+ wenige DE-Acks).

---

### CR-11 🟠 Ingest nicht crash-sicher / nicht transaktional

**Dateien:** `lib/ingest/ingest.ts:63-69`, `lib/ingest/store.ts:68-83`

```ts
const embedded = await embedChunks(drafts, embedder);
await store.replaceChunks({ ... });
```

Alle Embeddings werden im Speicher gehalten, erst am Ende wird geschrieben
(`DELETE` + Einzel-`INSERT`s). Bricht der Prozess während Embedding oder Insert ab,
ist der komplette Fortschritt verloren und der Video-Status bleibt ggf. auf
`processing`/`failed`; bereits gelöschte/teilweise eingefügte Chunks sind nicht
atomar.

Der MVP-Plan fordert für Ingest ausdrücklich „kleine Batches + Pacing“ und
„preferably checkpoint-resume“ (`BuddAI_MVP_Plan.md`, Decision 1.2). Checkpointing
fehlt.

**Impact**
Lange Videos müssen bei jedem Fehler komplett neu embedded werden (Gemini-Kosten,
Zeit, Rate-Limits). Teilzustände in der DB.

**Empfehlung**
- Chunks batchweise direkt nach dem Embedding persistieren.
- Resume-Punkt (z. B. `video_id` + `chunk_index`) speichern.
- `replaceChunks` in eine Transaktion packen (oder `DELETE` + Batch-`INSERT` atomar).

> **Zweitprüfung (Auto):** ✅ **bestätigt**, mit mildernder Nuance: Suche filtert
> `status = 'ready'`, daher werden Partial-Chunks nicht ausgeliefert. Trotzdem:
> Crash nach `DELETE` vernichtet gute Daten; Re-Ingest eines `ready`-Videos setzt
> früh auf `processing` und nimmt es aus der Suche; kein `UNIQUE (video_id,
> chunk_index)` → parallele Ingests können duplizieren. Checkpointing fehlt weiter.

---

### CR-12 🟠 `db-migrate`-SQL-Splitter fragil

**Datei:** `scripts/db-migrate.ts:19-23`

```ts
const statements = schema
  .split(/;\s*\n/)
  .map((s) => s.replace(/--[^\n]*/g, "").trim())
  .filter((s) => s.length > 0);
```

**Probleme**
- Kommentar behauptet „split on semicolons outside of dollar quotes“ – es gibt
  keinerlei Dollar-Quote-Behandlung.
- `--` wird auch **innerhalb von String-Literalen** entfernt.
- Statements ohne `;` + Newline-Kombination werden nicht getrennt.
- Keine Migrations-Historie/Versionsverwaltung; Änderungen an bestehenden Tabellen
  (`ALTER TABLE`) werden nicht abgedeckt.

**Impact**
Für das aktuelle `schema.sql` funktioniert es; die nächste Migration (z. B.
zusätzliche Spalte/Index) bricht oder wendet Statements falsch an.

**Empfehlung**
Ein Statement pro Datei unter `db/migrations/`, oder ein echtes Tool
(Drizzle/Prisma/node-pg-migrate) bzw. `pg`-Client mit Multi-Statement-Query.

> **Zweitprüfung (Auto):** ✅ **bestätigt** als latenter Bug. Aktuelles
> `schema.sql` hat keine `$$`-Blöcke / keine `;` in Strings — heute grün. Nächste
> Function-/DO-Migration würde mittendrin splitten. Keine Transaction um die
> Statement-Liste.

---

### CR-13 🟠 Eval-Test prüft echte Multi-Turn-Kette nicht

**Datei:** `scripts/eval-chat-followup.ts:12-25`

`chatTurn()` sendet nur `message`, `priorUserMessage` und `priorChunkIds`. Die
Server-Antwort enthält im `done`-Event eine `interactionId`
(`app/api/chat/route.ts:210-216`), die die **echte** Multi-Turn-Kette via
`previous_interaction_id` steuert. Der Eval liest sie nie und sendet sie nie zurück.

**Impact**
Der Test suggeriert, die Multi-Turn-Kette zu prüfen, testet aber nur die
Chunk-Reuse-Logik. Regressionen in `previous_interaction_id`, im Restart-Verhalten
oder in der Interaktions-Historie bleiben unentdeckt.

Zusätzlich tote Variablen: `t2blob` (`:80`) wird berechnet, aber nie verwendet;
`reuseHint` (`:16,62`) ist immer `""`.

**Empfehlung**

```ts
// done-Event auswerten und im nächsten Turn mitsenden
if (event === "done" && typeof payload.interactionId === "string") {
  interactionId = payload.interactionId;
}
...
body: JSON.stringify({ ..., previousInteractionId: interactionId })
```

Tote Felder entfernen.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Jeder Turn startet damit eine frische
> Gemini-Conversation. Zusätzlich: URL hardcodiert auf `localhost:3000`;
> `retrieval_mode` wird über SSE nicht exponiert — Chunk-Reuse von T3→T2 ist vom
> Client/Eval her schwer zu asserten.

---

### CR-14 🟠 Client ohne Abort/Cleanup

**Datei:** `components/chat-panel.tsx:338-355` (Fetch ab `:252`)

Der `while (true) { await reader.read() }`-Loop hat keinen `AbortController` und
kein Cleanup. Bei Navigation/Unmount läuft der Stream weiter; `setMessages` wird
auf einer unmounted Component aufgerufen. Ein hängender/langsamer Turn kann vom
Nutzer nicht abgebrochen werden.

**Impact**
Speicher-/Netzwerkressourcen bleiben hängen; React-Warnungen; keine Cancel-UX.

**Empfehlung**
`AbortController` pro Request erzeugen, `signal` an `fetch` übergeben und in einem
`useEffect`-Cleanup bzw. bei neuem Send `abort()` aufrufen. Im `catch`
`AbortError` gesondert (still) behandeln.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Kein `AbortController`/`signal` in
> `components`/`app`/`lib`. `busy` verhindert parallele Sends — Impact vor allem
> Unmount/Navigation. Server-Seite parallel: **CR-28** (kein `cancel()` am
> ReadableStream).

---

### CR-15 🟠 Fehlerpfad hinterlässt inkonsistenten Chat-State

**Datei:** `components/chat-panel.tsx:349-354` (Kontext `:230-238`)

```ts
} catch (err) {
  setMessages((prev) => prev.filter((m) => m.id !== assistantId));
  setSendError(...);
}
```

Bei einem Stream-Fehler wird nur die Assistant-Nachricht entfernt. Die soeben
gesendete **User-Nachricht bleibt** ohne Antwort stehen. `previousInteractionId`
wird nicht zurückgesetzt, und der nächste `sendMessage()` nimmt die fehlgeschlagene
User-Nachricht als `priorUserMessage` (`:230-232`).

**Impact**
Nach einem Fehler kann die nächste Anfrage mit falschem Kontext angereichert
werden; die UI zeigt eine unbeantwortete Nachricht ohne Retry-Möglichkeit.

**Empfehlung**
Fehlerzustand an der Assistant-/User-Nachricht markieren, Retry-Button anbieten und
`previousInteractionId` bewusst behandeln (beibehalten oder zurücksetzen, je nach
Fehlerart).

> **Zweitprüfung (Auto):** ⚠️ **teilweise bestätigt**. User-Nachricht bleibt +
> wird als `priorUserMessage` wiederverwendet: korrekt. Dass `previousInteractionId`
> **nicht** zurückgesetzt wird, ist eher **richtig** (letzter erfolgreicher
> Gemini-Thread; die fehlgeschlagene Turn-ID kam nie beim Client an). Das echte
> Problem ist die Paarung „fehlgeschlagene User-Message + ältere `priorChunkIds`“
> und fehlender Retry / Input bereits geleert.

---

### CR-16 🟡 Avatar rendert Icon nie

**Datei:** `components/chat-panel.tsx:388-392`

```tsx
<Avatar className="size-12" size="lg">
  {buddy.icon ? null : (
    <AvatarFallback className="text-sm">{initials}</AvatarFallback>
  )}
</Avatar>
```

Bei gesetztem `buddy.icon` wird **nichts** gerendert – der Avatar bleibt leer.
`AvatarImage` wird nirgends importiert/verwendet. Aktuell unkritisch, weil der Seed
`icon = NULL` setzt; sobald Icons kommen (laut Plan später vorgesehen), bricht die
UI still.

**Empfehlung**

```tsx
<Avatar className="size-12" size="lg">
  {buddy.icon ? <AvatarImage src={buddy.icon} alt={buddy.name} /> : null}
  <AvatarFallback className="text-sm">{initials}</AvatarFallback>
</Avatar>
```

> **Zweitprüfung (Auto):** ✅ **bestätigt** (latent). `AvatarImage` existiert in
> `components/ui/avatar.tsx`, wird im Chat-Panel nicht importiert. Seed: `icon = NULL`.

---

### CR-17 🟡 Fehlertyp über String-Match + internes Leak

**Dateien:** `lib/buddies.ts:20`, `app/api/buddies/system/route.ts:14`

```ts
throw new Error("no system buddy — run seed (1.3)");
...
const status = message.includes("no system buddy") ? 404 : 500;
```

**Probleme**
- Fehlertyp wird über einen String-Vergleich erkannt (bricht bei Textänderung).
- Die interne Meldung inkl. „run seed (1.3)“ wird an den Client geleakt.

**Empfehlung**
Eigene Error-Klasse `SystemBuddyMissingError` (oder `NotFoundError`) werfen und per
`instanceof` auf 404 mappen; nach außen eine neutrale Meldung senden.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Schlimmer: auch andere Errors (z. B.
> fehlende `DATABASE_URL`) können über denselben Pfad als Raw-Message an den
> Client gehen.

---

### CR-18 🟡 Doppelte Typdefinitionen (Client/Server)

**Dateien:** `components/chat-panel.tsx:22-37`, `lib/buddies.ts:3-8`, `app/api/chat/route.ts:175-183`

`SystemBuddy` und `ChatSource` existieren jeweils separat auf Client und Server.
Ändert sich das Server-Format (z. B. zusätzliches Feld, Umbenennung von `source`
oder `chunkId`), merkt das TypeScript auf der anderen Seite nicht.

**Empfehlung**
Gemeinsames `lib/types.ts` (oder `app/api/types.ts`) mit `SystemBuddy`,
`ChatSource`, `ChatRequest`, `SseEvent` und auf beiden Seiten importieren.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. `ChatSource` ist clientseitig typisiert;
> server baut dieselbe Shape inline ohne Shared-Type.

---

### CR-19 🟡 Unschöner Event-Cast im `onKeyDown`

**Datei:** `components/chat-panel.tsx:528-533`

```tsx
onKeyDown={(e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    void onSubmit(e as unknown as FormEvent);
  }
}}
```

Ein `KeyboardEvent` wird zu `FormEvent` gecastet, nur um `sendMessage(input)`
aufzurufen. Das umgeht die Typsicherheit und ist unnötig.

**Empfehlung**
`void sendMessage(input);` direkt aufrufen (bzw. eine gemeinsame `send()`-Funktion).

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Reiner Style/Type-Hygiene-Punkt.

---

### CR-20 🟡 Toter Code / ungenutzte Exporte & Dependencies

**Dateien:** `lib/search.ts:54-56,621`, `package.json:24,29`,
`components/ui/input.tsx`, `components/ui/badge.tsx`

- `isShortFollowUp()` ist nur ein ungenutzter Alias auf `isContinuingFollowUp()`.
- Lint-Warning in `lib/search.ts:621`: `_s` ungenutzt (`map(({ _score: _s, ...hit }) => hit)`).
- `lucide-react` wird nirgends importiert (`package.json:24`).
- `Input` und `Badge`-Komponenten werden nirgends verwendet.
- `clsx`/`tailwind-merge` werden nur von `lib/utils.ts` genutzt, das nur
  `chat-panel.tsx` verwendet – der Rest nutzt das `cn`-Package.

**Empfehlung**
Ungenutzte Exporte/Dependencies entfernen; vorher mit
`npx depcheck` bzw. `knip` gegenprüfen. Ungenutzte shadcn-Komponenten können
bewusst bleiben, sollten dann aber als Registry-Vorrat dokumentiert sein.

> **Zweitprüfung (Auto):** ✅ **bestätigt** (ESLint: `_s`, `t2blob`). shadcn-
> Vorrat (`Input`/`Badge`) bewusst behalten ok, wenn dokumentiert.

---

### CR-21 🟡 Zwei `cn`-Implementierungen parallel

**Dateien:** `lib/utils.ts:1-6` vs. `components/ui/*.tsx`

```ts
// lib/utils.ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
```

Alle `components/ui/*` importieren dagegen `cn` aus dem `cn`-Package
(`shadcn` base-nova). Damit gibt es zwei Merge-Engines im Projekt. Solange beide
gleich funktionieren, ist das unsichtbar – bei Tailwind-v4-Sonderfällen können
unterschiedliche Merge-Regeln aber zu abweichendem Styling führen.

**Empfehlung**
Eine Quelle wählen. Da die UI-Komponenten aus der Registry kommen, bietet sich
`cn` aus dem Package überall an; `lib/utils.ts` dann nur noch re-exportieren:

```ts
export { cn } from "cn";
```

und `clsx`/`tailwind-merge` entfernen (falls nirgends sonst gebraucht).

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Konsolidierung sinnvoll, niedriger
> Dringlichkeit.

---

### CR-22 🟡 Robusteres Embed-Error-Handling + Client-Singleton

**Datei:** `lib/embed.ts:27-33,60-77` (Vergleich: `lib/chat.ts:56-110`)

`isRateLimited()` prüft nur `err.status` und die Top-Level-Message. `lib/chat.ts`
macht das deutlich gründlicher (`status`, `statusCode`, `cause`, `error.message`).
Zudem werden im Embed-Pfad nur 429er retried, 5xx/Netzwerkfehler nicht.

`getClient()` erzeugt sowohl in `lib/embed.ts` als auch in `lib/chat.ts` bei jedem
Aufruf eine neue `GoogleGenAI`-Instanz. Beim Ingest bedeutet das eine Instanz pro
Batch.

**Impact**
Seltene, aber echte 429er können unerkannt durchrutschen; unnötige Client-Erzeugung.

**Empfehlung**
Fehlererkennung aus `lib/chat.ts` in ein gemeinsames Util ziehen und beide Pfade
nutzen; `GoogleGenAI` als Modul-Singleton cachen.

> **Zweitprüfung (Auto):** ⚠️ **teilweise / Robustheitslücke**. Beide Hälften
> (schwächere Detection + kein Singleton) sind faktisch korrekt; nichts bricht
> heute hart. Der größere verwandte Punkt ist **CR-27** (Retry-Budget am Chat-
> Pfad), nicht die Client-Instanziierung.

---

### CR-23 🟡 `.txt`-Transcript-Loader praktisch tot, Repo-Bloat

**Dateien:** `lib/ingest/transcript.ts:32-47`, `data/transcripts/`

Der `.txt`-Zweig erzeugt synthetische Timestamps (`start = i`, `duration = 1`) –
also fachlich falsche Quellenangaben. Er wird von keinem Seed-/Script-Pfad
aufgerufen: `scripts/ingest.ts:115` und `scripts/count-chunks.ts:20-26` nutzen immer
`.json`. Damit ist der Code tot und würde bei Nutzung falsche YouTube-Timestamps
produzieren.

Zusätzlich sind in `data/transcripts/` sowohl `.json` als auch `.txt` committed
(5,8 MB), wobei die `.txt` nur den Header + eine lange Textzeile enthält und sich
vollständig aus dem `.json` regenerieren lässt. Die `.json` sind mit `indent=2`
aufgebläht (bis ~37k Zeilen für ein Video).

**Empfehlung**
Entweder `.txt`-Loader entfernen oder klar dokumentieren, dass er nur ein
Notfall-Fallback ohne echte Timestamps ist (dann Quellen-UI entsprechend kennzeichnen).
`data/transcripts/*.txt` aus dem Repo nehmen bzw. generierte Daten gitignoren und
per `transcript:download` reproduzieren.

> **Zweitprüfung (Auto):** ⚠️ **teilweise**. „Praktisch tot“ + synthetische
> Timestamps: bestätigt. „Repo-Bloat“ relativ mild (~5,8 MB / 30 Dateien) — eher
> Aufräumen als Performance-Thema.

---

### CR-24 🟡 Modell-IDs werden nicht validiert

**Dateien:** `lib/chat.ts:5-6`, `lib/embed.ts:3`

```ts
export const CHAT_MODEL = "gemini-3.5-flash-lite";
export const CHAT_MODEL_FALLBACKS = ["gemini-3.1-flash-lite"] as const;
export const EMBEDDING_MODEL = "gemini-embedding-001";
```

Die IDs sind hartkodiert und werden nirgends beim Start/Deploy geprüft. Ein Tippfehler
oder eine API-Umbenennung fällt erst zur Laufzeit auf – dann als generischer
„Buddy is busy“-Fehler, der die eigentliche Ursache verdeckt.

**Empfehlung**
Beim Start (oder in einem Health-Check-Script) die Modelle einmal auflisten/validieren
und einen klaren Fehler loggen. Alternativ via Env-Var konfigurierbar machen:
`CHAT_MODEL` / `CHAT_MODEL_FALLBACKS` mit Default.

> **Zweitprüfung (Auto):** ✅ **bestätigt**. Verstärkt durch **CR-26**: ein Model-
> 404 kann als „chat too old“ Soft-Restart missverstanden werden, statt klar als
> Konfigurationsfehler zu scheitern.

---

## 2b. Neue Findings (Zweitprüfung — Auto)

> Dieser Abschnitt existiert **nur** in der Zweitprüfung. IDs CR-25–CR-30.

### CR-25 🔴 Beliebiger `buddyId` ohne Auth/Ownership

**Datei:** `app/api/chat/route.ts:120-123` (+ Retrieval/`getChunksByIds`)

```ts
const buddyId =
  typeof body.buddyId === "string" && body.buddyId.trim()
    ? body.buddyId.trim()
    : await getSystemBuddyId();
```

**Problem**
Der Client steuert `buddyId`. Der Server prüft nur „non-empty string“ und castet
`::uuid` — **keine Auth, kein Ownership, kein `kind`-Check**. Jeder Caller kann
Chunks eines beliebigen Buddies lesen (über Search/Reuse); `sources` liefern
Excerpts zurück.

**Impact**
Heute (nur System-Buddy) begrenzt. Sobald User-Buddies existieren: direkter
Cross-Tenant-Lesezugriff. Ungültige UUIDs → Postgres-Fehler → 500 (siehe CR-06).

**Empfehlung**
Client-`buddyId` ignorieren und immer System-Buddy nutzen, **oder** Ownership/
Session binden + UUID-Regex. Vor Multi-Buddy-Launch zwingend.

> **Zweitprüfung (Auto):** neu · Priorität vor User-Buddy-Features.

---

### CR-26 🟠 `isExpiredInteractionError` zu breit

**Datei:** `lib/chat.ts:112-122`

```ts
if (status === 404) return true;
return (
  msg.includes("not found") ||
  msg.includes("expired") ||
  …
);
```

**Problem**
Jeder HTTP-404 und jede Message mit „not found“ triggert Soft-Restart („Your
previous chat is too old“), auch bei falscher Model-ID oder anderen Not-Found-
Fehlern. Nutzer verliert Kontext; Ursache wird verschleiert.

**Impact**
Falsche UX-Diagnose; in Kombination mit CR-03/CR-24 schwer debugbar. Model-404
auf dem Primary-Modell wird im Fallback-Loop nicht als „nächstes Modell“
behandelt (nur Transient), sondern außen als Expired missverstanden.

**Empfehlung**
Engere Heuristik (explizite Interaction-/previous_interaction-Fehlercodes oder
Message-Patterns). Model-Not-Found separat behandeln und klar loggen.

> **Zweitprüfung (Auto):** neu · eng verwandt mit Soft-Restart-Idee (Abschnitt 3).

---

### CR-27 🟠 Embed-Retry-Budget am Chat-Pfad (~270 s)

**Datei:** `lib/embed.ts:59-81` (genutzt von `embedQuery` in `app/api/chat/route.ts`)

```ts
const maxAttempts = 8;
let delayMs = 6000;
// … delayMs = Math.min(delayMs * 2, 60_000)
```

**Problem**
Ingest-Backoff (8 Attempts, Delays 6→12→24→48→60→60→60 s ≈ **~270 s Sleep**) gilt
auch für Live-Chat-`embedQuery`. Ein 429 vor dem Stream kann die Function Minuten
blockieren — oft länger als Vercel-Default-Timeouts. DB-Insert und Rate-Limit-
Token sind dann schon verbraucht.

**Impact**
Hängende UI, Timeouts ohne Stream, unnötige Gemini-/DB-Kosten. Verstärkt CR-07.

**Empfehlung**
Getrennte Budgets: Chat 1–2 Retries / kurze Delays; Ingest behält langes Budget.
Optional `embedQuery` eigener Wrapper.

> **Zweitprüfung (Auto):** neu · zusammen mit CR-07 priorisieren.

---

### CR-28 🟠 Kein Server-Cancel bei Client-Disconnect

**Datei:** `app/api/chat/route.ts:186-228` (ReadableStream ohne `cancel`)

**Problem**
Der SSE-`ReadableStream` hat keinen `cancel()`-Handler; Request-`signal` wird
nicht an Gemini durchgereicht. Bricht der Client ab (Navigation, Tab-Close,
AbortController nach CR-14), läuft der Upstream-Stream weiter; DB-`UPDATE` und
weitere Tokens fallen trotzdem an. `controller.enqueue` nach Close kann werfen.

**Impact**
Kosten bei Abbruch; Ressourcenlecks; noisy Errors im Stream-`catch`/`finally`.

**Empfehlung**
`cancel()` am Stream; AbortSignal an Upstream wo möglich; nach Disconnect keine
weiteren Gemini-/DB-Writes. Zusammen mit CR-14 (Client-Abort) fixen.

> **Zweitprüfung (Auto):** neu · Server-Gegenstück zu CR-14.

---

### CR-29 🟡 Rate-Limit vor Body-Validierung verbraucht

**Datei:** `app/api/chat/route.ts:72-85`

**Problem**
`takeToken` läuft **vor** JSON-Parse und Message-Validierung. Kaputte Requests
(ungültiges JSON, leere Message, zu langer Body) zählen gegen das IP-Limit und
können legitime Nutzer blockieren — besonders zusammen mit spoofbarem XFF (CR-04).

**Empfehlung**
Erst Body validieren (400er), dann Rate-Limit — oder Invalid-Requests nicht
(bzw. getrennt/aggressiver) zählen.

> **Zweitprüfung (Auto):** neu · kleines Ops-/Abuse-Detail zu CR-04/CR-06.

---

### CR-30 🟡 Unindexierte lexical `LIKE`-Scans

**Datei:** `lib/search.ts` (`searchChunksByTerms`, `lower(c.content) LIKE '%'||…`)

**Problem**
Parametrisierte Queries → **kein** SQL-Injection. Aber `LIKE '%term%'` auf
`lower(content)` ist ein Full Scan, bis zu 5× pro Chat-Request. Skaliert mit
Corpusgröße linear schlecht.

**Empfehlung**
`pg_trgm` / GIN oder `tsvector`/Full-Text; oder Scoring stärker auf Vector legen
und Lexical begrenzen.

> **Zweitprüfung (Auto):** neu · mittelfristig mit CR-08/CR-09.

---

## 3. Was bereits gut gelöst ist

- **Klare Trennung der Schichten:** Ingest (`lib/ingest/`) ist als Pipeline mit
  Interfaces (`Embedder`, `IngestStore`) aufgebaut und dadurch testbar/austauschbar.
- **SSE-Protokoll** (`sources` → `delta*` → `done`/`error`) ist serverseitig und
  clientseitig konsistent umgesetzt; `consumeSseBuffer()` verarbeitet unvollständige
  Frames korrekt über Chunk-Grenzen hinweg.
- **Retrieval ist deutlich durchdachter als reine Vektorsuche:** Distanz-Bänder,
  Cross-Video-Filter, Diversify, Forward-Expand und Lexical-Pinning sind sauber
  gekapselt und einzeln exportiert. Die 44 Retrieval-Evals laufen grün.
- **Soft-Restart** bei abgelaufener `previous_interaction_id` ist wie im Plan
  umgesetzt (neuer Thread + freundlicher Hinweis, kein technischer Fehler).
- **SQL ist durchgängig parametrisiert** (Tagged Templates, `::uuid`, `::vector`) –
  keine erkennbaren Injection-Risiken.
- **Next-16-spezifische Details** sind korrekt: `connection()` in der Buddy-Route
  für Cache Components, `LayoutProps<"/">`, dynamische Route-Handler.
- **Fehlerbehandlung im Chat-Stream** ist auf Client-Seite robust: Non-SSE-Antworten
  werden als JSON-Fehler gelesen, `error`-Events werfen, fehlendes `done` wird erkannt.

> **Zweitprüfung (Auto):** Positivliste fair und bestätigt. Ergänzungen:
> - Kein XSS-Pfad gefunden (`react-markdown` ohne `rehype-raw`, kein
>   `dangerouslySetInnerHTML` in App-Code).
> - Secrets nicht im Repo (`.env*` gitignored; nur `process.env`).
> - Soft-Restart-**Idee** gut — Erkennung aber zu breit (**CR-26**).

---

## 4. Empfohlene Reihenfolge (Roadmap)

> **Zweitprüfung (Auto):** Reihenfolge des Erstreviews weitgehend übernommen;
> CR-02-Schwere runter; CR-27 mit CR-07; CR-25 vor Multi-Buddy; CR-28 mit CR-14.

### Sofort (Quick Wins, < 1 h)
1. **CR-02** Font-Fix (1 Zeile, sofort sichtbar) — *Schwere runter, Fix bleibt first.*
2. **CR-05** Logging hinter `DEBUG_GEMINI` gaten.
3. **CR-06** JSON/UUID-Validierung → 400.
4. **CR-20** Lint-Warnings und offensichtliche tote Exporte entfernen.
5. **CR-29** Rate-Limit erst nach Validierung *(neu, Auto)*.

### Kurzfristig (1–2 Tage)
6. **CR-01** Follow-up-Klassifikation korrigieren + neue Eval-Cases mit
   `priorChunkIds`.
7. **CR-03** Fallback nach erstem Delta unterbinden.
8. **CR-04** Rate-Limit auf KV/Redis umstellen (vertrauenswürdige IP; Spoofing).
9. **CR-07 + CR-27** `maxDuration` setzen **und** Chat-Embed-Retry-Budget trennen.
10. **CR-13** Eval um echte `interactionId`-Kette erweitern.
11. **CR-15/CR-14/CR-28** Chat-State/Cancel Client **und** Server-Disconnect.
12. **CR-26** Expired-Interaction-Heuristik enger *(neu, Auto)*.
13. **CR-25** `buddyId` ignorieren oder Ownership — spätestens vor User-Buddies.

### Mittelfristig (Architektur/Performance)
14. **CR-08** Batch-Inserts und Sammel-Queries.
15. **CR-11** Checkpoint/Resume + Transaktion im Ingest.
16. **CR-09/CR-10** Lexical Matching (Wortgrenzen, Unicode).
17. **CR-12** Migrations-Setup auf belastbare Basis stellen.
18. **CR-18/CR-21/CR-22** Typen und Utilities konsolidieren.
19. **CR-30** Trigram/FTS für Lexical *(neu, Auto)*.

---

## 5. Anhang: ausgeführte Checks

### Erstreview

```bash
npx tsc --noEmit                 # 0 Fehler
npx eslint                       # 0 Errors, 2 Warnings
npx next build                   # erfolgreich, alle Routen wie erwartet
```

**ESLint-Warnings im Detail**

```
lib/search.ts:621:21        '_s' is defined but never used
scripts/eval-chat-followup.ts:80:9  't2blob' is assigned a value but never used
```

**Reproduktion CR-01**

```bash
npx tsx -e "import { isContinuingFollowUp } from './lib/search.ts';
for (const m of ['What is LTV?','What is CAC?','What is SaaS?','What is AI?']) \
  console.log(m, isContinuingFollowUp(m));"
# → alle true (unerwartet)
```

**Nachweis CR-02**

```bash
grep -o -- '--font-sans:[^;}]*' .next/static/chunks/*.css
# → --font-sans:var(--font-sans)
```

### Zweitprüfung (Auto) — zusätzlich ausgeführt

```bash
# CR-01 erneut bestätigt
npx tsx -e "import { isContinuingFollowUp } from './lib/search.ts';
for (const m of ['What is LTV?','What is CAC?','What is SaaS?','What is AI?',
  'yes','tell me more','Why should I sell to rich people first?'])
  console.log(JSON.stringify(m), isContinuingFollowUp(m));"
# → LTV/CAC/SaaS/AI/yes/tell me more = true
# → lange neue Frage = false

npx eslint   # Warnings unverändert: _s, t2blob
```

Code-Stellen für CR-03–CR-30 manuell gegen `lib/chat.ts`, `lib/embed.ts`,
`lib/rate-limit.ts`, `lib/search.ts`, `app/api/chat/route.ts`,
`components/chat-panel.tsx` gelesen und abgeglichen.

### Zweitprüfung — Kurzfazit

| Kategorie | Ergebnis |
|-----------|----------|
| Erstreview CR-01–CR-24 falsch? | Nein — keines widersprochen |
| Schwere/Nuance korrigiert | CR-02 ↓; CR-04/CR-07/CR-11 Nuancen; CR-15/22/23 teilweise |
| Neu ergänzt | CR-25–CR-30 |
| Review-Qualität Erstpass | Hoch; Lücken vor allem Auth/Ops/Disconnect/Embed-Budget |
