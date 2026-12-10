# BuddAI — Code Review

**Date (initial review):** 2026-12-08  
**Date (second pass):** 2026-12-08  
**Date (third pass):** 2026-12-08  
**Date (status update):** 2026-12-09  
**Scope:** entire repository (`app/`, `components/`, `lib/`, `db/`, `scripts/`)  
**Base commit:** `c945a8d`  

| Pass | Tool | Model |
|------|------|--------|
| Initial review | OpenCode | DeepSeek v4.1 Flash |
| Second pass | Grok Build | Auto |
| Third pass | Grok Build | Grok 4.7 Extra High Fast |
| Status update | — | — |

**Initial review (OpenCode, DeepSeek v4.1 Flash):** findings CR-01–CR-24.  
**Second pass (Grok Build, Auto):** verified CR-01–CR-24 against the current code; added nuances, severity corrections, and new findings CR-25–CR-30.  
**Third pass (Grok Build, Grok 4.7 Extra High Fast):** re-read the code behind CR-01–CR-30. Second pass holds, except the runtime story in **CR-26** and the “soft restart works” note in section 3. Added CR-31–CR-32.  
**Status update (2026-12-09):** only **CR-02** changed — font wiring is fixed; Geist is applied. No other findings re-checked.

> **How to read this doc:** Sections and findings from the initial review are preserved.
> Blocks labeled **`Second pass (Auto)`** are follow-up comments from Grok Build
> Auto (confirm / contradict / nuance). **Section 2b** contains only new findings
> from that pass. Blocks labeled **`Third pass`** are from Grok Build with
> Grok 4.7 Extra High Fast and correct or extend the second pass.
> **Section 2c** is the third-pass contradiction plus new findings.
> **`Status update`** marks fixes landed after the third pass without a full re-review.

---

## 1. Summary

The codebase is compact, cleanly layered, and unusually well structured for an MVP.
Build, TypeScript (strict), and ESLint all pass. The issues found are therefore mostly
**logic bugs, ops/privacy concerns, and performance**, not compile or type errors.

> **Second pass (Auto):** Overall verdict confirmed. Almost all initial-review findings
> hold up against the code — none are wrong. Main corrections: **CR-02** rated 🔴 High
> is overstated (cosmetic); **CR-04** memory leak on Vercel is less dramatic than
> XFF spoofing; **CR-07** underestimates the shared embed retry budget (~270 s);
> **CR-15** only partially. Also missing: auth/ops topics (arbitrary `buddyId`,
> over-broad soft restart, no disconnect cancel) — see CR-25–CR-30.

> **Third pass:** Agree with that verdict on CR-01–CR-25 and CR-27–CR-30.
> **CR-26 is the exception:** `isExpiredInteractionError` is too broad as a
> function, but it does not run on the create path, so it does not cause the
> soft restart the second pass describes. The live bug is the opposite
> (**CR-31**): expired threads are relabeled “high demand” and never restart.
> Section 3’s “soft restart matches the plan” describes the intent, not the
> current control flow.

### Tooling status

| Check | Result |
|-------|--------|
| `npx tsc --noEmit` | ✅ 0 errors (strict) |
| `npx eslint` | ✅ 0 errors, 2 warnings |
| `npx next build` | ✅ succeeded (Next.js 16.4.6, Turbopack) |
| Retrieval eval (`scripts/eval-retrieval-last.json`) | ✅ 44/44 cases green (as of 2026-12-05) |

> **Second pass (Auto):** Tooling status not fully re-run; ESLint warnings and the
> CR-01 reproduction were independently confirmed (see appendix).

### Findings overview

| ID | Severity (initial) | Title | File | Second pass |
|----|--------------------|-------|------|-------------|
| CR-01 | 🔴 High | Short new questions misclassified as follow-ups | `lib/search.ts` | ✅ confirmed |
| CR-02 | 🔴 High → **🟠 Medium** | Font wiring broken (Geist never applied) | `app/globals.css`, `app/layout.tsx` | ✅ confirmed, severity ↓ · **✅ fixed 2026-12-09** |
| CR-03 | 🔴 High | Model fallback can duplicate streamed text | `lib/chat.ts` | ✅ confirmed |
| CR-04 | 🔴 High | Rate limit ineffective on Vercel + memory leak | `lib/rate-limit.ts` | ✅ confirmed, nuance |
| CR-05 | 🔴 High | Full chat/transcript payload logged in production | `app/api/chat/route.ts` | ✅ confirmed |
| CR-06 | 🟠 Medium | Invalid requests return 500 instead of 400 | `app/api/chat/route.ts` | ✅ confirmed |
| CR-07 | 🟠 Medium | No `maxDuration` — work happens before the stream | `app/api/chat/route.ts` | ✅ confirmed, underestimated |
| CR-08 | 🟠 Medium | N+1 / sequential DB round-trips | `lib/ingest/store.ts`, `lib/search.ts` | ✅ confirmed |
| CR-09 | 🟠 Medium | Lexical search: acronyms as substring matches | `lib/search.ts` | ✅ confirmed |
| CR-10 | 🟠 Medium | Lexical recall not multilingual | `lib/search.ts` | ✅ confirmed |
| CR-11 | 🟠 Medium | Ingest not crash-safe / not transactional | `lib/ingest/ingest.ts`, `lib/ingest/store.ts` | ✅ confirmed, nuance |
| CR-12 | 🟠 Medium | `db-migrate` SQL splitter is fragile | `scripts/db-migrate.ts` | ✅ confirmed (latent) |
| CR-13 | 🟠 Medium | Eval does not exercise the real multi-turn chain | `scripts/eval-chat-followup.ts` | ✅ confirmed |
| CR-14 | 🟠 Medium | Client has no abort/cleanup | `components/chat-panel.tsx` | ✅ confirmed |
| CR-15 | 🟠 Medium | Error path leaves inconsistent chat state | `components/chat-panel.tsx` | ⚠️ partial |
| CR-16 | 🟡 Low | Avatar never renders icon | `components/chat-panel.tsx` | ✅ confirmed |
| CR-17 | 🟡 Low | Error type via string match + internal leak | `app/api/buddies/system/route.ts` | ✅ confirmed |
| CR-18 | 🟡 Low | Duplicate type definitions (client/server) | `components/chat-panel.tsx`, `lib/buddies.ts` | ✅ confirmed |
| CR-19 | 🟡 Low | Ugly event cast in `onKeyDown` | `components/chat-panel.tsx` | ✅ confirmed |
| CR-20 | 🟡 Low | Dead code / unused exports & dependencies | several | ✅ confirmed |
| CR-21 | 🟡 Low | Two parallel `cn` implementations | `lib/utils.ts`, `components/ui/*` | ✅ confirmed |
| CR-22 | 🟡 Low | Stronger embed error handling + client singleton | `lib/embed.ts`, `lib/chat.ts` | ⚠️ partial |
| CR-23 | 🟡 Low | `.txt` transcript loader effectively dead, repo bloat | `lib/ingest/transcript.ts`, `data/` | ⚠️ partial |
| CR-24 | 🟡 Low | Model IDs are not validated | `lib/chat.ts`, `lib/embed.ts` | ✅ confirmed |
| **CR-25** | **🔴 High** | **Arbitrary `buddyId` without auth/ownership** | `app/api/chat/route.ts` | **new (Auto)** |
| **CR-26** | **🟠 Medium** | **`isExpiredInteractionError` too broad** | `lib/chat.ts` | **new (Auto)** · **third pass: ❌ runtime contradicted → CR-31** |
| **CR-27** | **🟠 Medium** | **Embed retry budget on the chat path (~270 s)** | `lib/embed.ts` | **new (Auto)** |
| **CR-28** | **🟠 Medium** | **No server cancel on client disconnect** | `app/api/chat/route.ts` | **new (Auto)** |
| **CR-29** | **🟡 Low** | **Rate limit consumed before body validation** | `app/api/chat/route.ts` | **new (Auto)** |
| **CR-30** | **🟡 Low** | **Unindexed lexical `LIKE` scans** | `lib/search.ts` | **new (Auto)** |
| **CR-31** | **🟠 Medium** | **Soft restart unreachable; non-429 errors relabeled “high demand”** | `lib/chat.ts` | **new (third pass)** |
| **CR-32** | **🟡 Low** | **Analytics UPDATE after a finished answer wipes it** | `app/api/chat/route.ts`, `components/chat-panel.tsx` | **new (third pass)** |

---

## 2. Detailed findings (initial review + comments)

### CR-01 🔴 Short new questions misclassified as follow-ups

**File:** `lib/search.ts:101-102` (effect in `app/api/chat/route.ts:137-144`)

```ts
const words = m.split(/\s+/).filter(Boolean);
if (words.length <= 3 && m.length <= 24) return true;
```

**Problem**
`isContinuingFollowUp()` treats **every** message with at most three words and max
24 characters as topic-continuing. Verified against the actual code:

```
"What is LTV?"  → true
"What is CAC?"  → true
"What is SaaS?" → true
"What is AI?"   → true
```

Once the previous assistant reply had `sources` (i.e. `priorChunkIds`),
`app/api/chat/route.ts:139-144` enters **reuse mode**: chunks from the previous
answer are loaded as context even though the user started a new topic. The reply is
then generated from the wrong transcript passages.

Why the evals miss this: in the `saas` case (`scripts/eval-retrieval.ts:56-60`) it is
the **first** turn, so there are no `priorChunkIds` yet — the bug only shows up in an
ongoing chat.

**Impact**
Wrong answers on short topic switches (LTV, CAC, SaaS, AI, ROI …) — exactly the kind
of questions a RAG buddy is for. Hard to debug because the answer still sounds
plausible.

**Recommendation**
Do not gate on word count alone; only treat real anaphora/acks as continuing:

```ts
// Pseudocode
if (words.length <= 3) {
  if (ACKNOWLEDGEMENTS.has(lower)) return true;           // yes/no/ok/…
  if (ANAPHORA.test(lower)) return true;                  // "why is that", "tell me more"…
  if (queryTerms(m).length === 0) return true;            // filler only
  return false;                                           // "What is LTV?" → new topic
}
```

Also in the chat route: reuse only when the new message has no new content terms that
were absent from the previous topic.

**Test needs**
New eval cases with `priorChunkIds` set:
`"What is LTV?"` after `"Why should I sell to rich people first?"` → `expectReuse: false`.

> **Second pass (Auto):** ✅ **confirmed** (highest priority among correctness bugs).
> Independently reproduced: LTV/CAC/SaaS/AI → `true`, longer new question → `false`.
> Recommendation (anaphora/acks instead of blanket word count) is sound; a content-term
> diff against the previous topic is also useful.

> **Third pass:** ✅ **confirmed**, including German. Re-ran `isContinuingFollowUp`:
> `"Was ist LTV?"` / `"Was ist CAC?"` → `true` (3 words, ≤ 24 chars) even though
> `queryTerms` already sees `ltv` / `cac`. The content-term check at lines 104–110
> never runs for these. Related: when reuse misses (`getChunksByIds` empty),
> `enrichWithPriorUser: continuing` still prepends the previous user text, so a
> short topic switch can pollute the embed even without chunk reuse.

---

### CR-02 🔴 Font wiring broken (Geist never applied)

**Files:** `app/globals.css:10-12`, `app/layout.tsx:6,11`

`app/layout.tsx` loads the fonts under their own CSS variable names:

```tsx
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
```

`app/globals.css` refers to itself instead:

```css
@theme inline {
  --font-sans: var(--font-sans);      /* self-reference */
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-sans);
}
```

**Evidence**
Built CSS actually contains:

```css
--font-sans:var(--font-sans);
```

A cyclic `var()` is “invalid at computed-value time”. `font-sans` falls back to the
browser default (often Times/serif). `--font-geist-sans` is referenced **nowhere**.

**Impact**
The app does not render in Geist. Visually obvious, but easy to miss because it throws
no error.

**Recommendation**

```css
@theme inline {
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-geist-sans);
}
```

Alternative: set `variable: "--font-sans"` in the layout and leave the theme line as-is.

> **Second pass (Auto):** ✅ **confirmed**, but severity **🔴 → 🟠 Medium**
> (🟡 is fine for MVP correctness). Clear bug and a one-line fix — still a quick win.
> No wrong answers, no cost, no privacy issue. “High” is overstated relative to
> CR-01/CR-03/CR-05.

> **Status update (2026-12-09):** ✅ **fixed.** `app/globals.css` now maps
> `--font-sans` / `--font-heading` to `var(--font-geist-sans)` (and keeps a
> `:root` fallback stack). Geist is applied; this finding is closed.

---

### CR-03 🔴 Model fallback can duplicate streamed text

**File:** `lib/chat.ts:244-277` (comment `:231-234`)

```ts
const result = await consumeInteractionStream(stream, opts.onDelta);
```

`consumeInteractionStream` calls `onDelta` **during** the stream. If the stream later
throws a transient error, it lands in the `catch` of `openAndConsume`:

```ts
} catch (err) {
  lastErr = err;
  if (err instanceof ChatUpstreamError && isTransientGeminiError(err)) continue;
  if (isTransientGeminiError(err)) continue;
  throw err;
}
```

`continue` jumps to the next model → the new stream sends the full answer **again**.
The client appends it via `onDelta` to the already shown text
(`components/chat-panel.tsx:302-310`), i.e. duplicated/jumbled output. The comment in
`lib/chat.ts` claims “mid-stream errors throw”, which does not match reality.

**Impact**
Visibly duplicated or truncated text on mid-stream transient errors (e.g. Gemini
`error` event with “high demand”, which `isTransientGeminiError` treats as transient).

**Recommendation**

```ts
let sawDelta = false;
const onDelta = (text: string) => { sawDelta = true; opts.onDelta(text); };

// in catch:
if (sawDelta) throw err; // no model switch after the first token
```

If switching after partial output is desired, the client needs an explicit
`reset`/`restart` event and must discard the previous text.

> **Second pass (Auto):** ✅ **confirmed**. `consumeInteractionStream` throws a
> `ChatUpstreamError` on `event_type === "error"`; `isTransientGeminiError` matches
> “high demand” / 429 / 503 in the message — then `continue` after deltas already
> sent. The “mid-stream errors throw” comment is misleading: they throw from the
> consumer but are caught in the fallback loop.

> **Third pass:** ✅ **confirmed**, with a narrower target. `withTransientRetry`
> wraps only `interactions.create()` (before any `onDelta`), so the same-model
> retry does **not** duplicate text. Duplication is the `for (const model of models)`
> `continue` after `consumeInteractionStream` has already called `onDelta`.
> A non-transient mid-stream error still throws out of the loop and does not
> duplicate. See also **CR-31**: create-time failures are rewritten to status 503
> before this check.

---

### CR-04 🔴 Rate limit ineffective on Vercel + memory leak

**File:** `lib/rate-limit.ts:5,29-40`

```ts
const buckets = new Map<string, Bucket>();
```

**Problem A — effectiveness:** The limit is per process. On Vercel serverless each
function instance has its own buckets; with cold starts and multiple instances the
effective limit is much higher than “10 messages / 60 s”.

**Problem B — memory leak:** `buckets` is never pruned. Every new key (IP) stays in
the map forever. Because `clientIpFromRequest()` reads `x-forwarded-for`, an attacker
can create unbounded keys with rotating header values → unbounded growth.

**Impact**
Cost control / abuse protection is unreliable; long-term memory pressure. Documented
as MVP (“Enough for MVP”), but a real production risk because every chat request
incurs Gemini cost.

**Recommendation**
- Redis/KV-based sliding window (Upstash, Vercel KV, Neon-based).
- At minimum: periodically prune the map (`setInterval`) and cap key count.
- Also consider a daily global budget/quota.

> **Second pass (Auto):** ✅ **confirmed**, with nuance: on Vercel instances are
> **ephemeral** — unbounded map growth is less dramatic there than on a long-running
> Node process. The larger side issue (only indirect in the initial review):
> `x-forwarded-for` is client-controllable → limit is trivially spoofable. 🔴 remains
> justified for Gemini cost/abuse; fix priority should focus on shared KV + a trusted
> IP (platform header) more than map pruning alone.

---

### CR-05 🔴 Full chat/transcript payload logged in production

**File:** `app/api/chat/route.ts:23-64` (call site `:164-173`)

```ts
console.log(JSON.stringify(payload, null, 2));
```

Logged fields include the full user message (`input`), the complete
`system_instruction` including **all chunk contents** (`retrieved_chunks[].content`),
`buddyId`, and `embedText`. There is no environment check — this also runs in
production.

**Impact**
- Privacy: raw user input and transcripts land in Vercel/provider logs.
- Log volume and cost (several KB to tens of KB of JSON per request).
- Hard to debug other issues because everything else is drowned out.

**Recommendation**

```ts
const DEBUG_GEMINI = process.env.DEBUG_GEMINI === "1";
function logGeminiPayload(opts) {
  if (!DEBUG_GEMINI) return;
  // metadata only: counts, ids, distances — no content/input fields
}
```

Also truncate content to e.g. 120 characters when debugging is needed.

> **Second pass (Auto):** ✅ **confirmed**. Comment says “Dev-visible”; code is not
> gated. High privacy/cost upside quick win — keep as an immediate fix.

---

### CR-06 🟠 Invalid requests return 500 instead of 400

**File:** `app/api/chat/route.ts:84-85` (fallback `:237-253`)

```ts
const body = await req.json();
const message = String(body.message ?? "").trim();
```

- Invalid/empty JSON → `req.json()` throws → outer `catch` → **500**.
- JSON `null` → `body.message` throws TypeError → **500**.
- Invalid `buddyId` string → `${buddyId}::uuid` (`:126-130`) throws → **500**.
- `body.message` as object/array → `"[object Object]"` is stored and processed.

**Impact**
Wrong HTTP semantics, hard-to-separate client vs server failures, unnecessary
Sentry/log noise.

**Recommendation**
Handle JSON parse separately; require `typeof body === "object" && body !== null`;
validate `buddyId` with a UUID regex and return 400 on invalid values (or fall back
to the system buddy). Optional: Zod schema for the whole body.

> **Second pass (Auto):** ✅ **confirmed**. Additionally: primitive bodies like `5`
> or `"x"` sometimes fall through to 400 “message required”; object messages really
> become `"[object Object]"` and go to embed/Gemini. See also CR-25 (ownership) and
> CR-29 (rate limit before validation).

---

### CR-07 🟠 No `maxDuration` — work happens before the stream

**File:** `app/api/chat/route.ts` (entire pre-stream path), `lib/chat.ts:143-174`

Before returning the SSE `Response`, the handler runs:

1. Rate limit
2. `chat_user_inputs` insert
3. optionally `getChunksByIds`
4. `embedQuery` (network, up to 8 retries × 60 s in `lib/embed.ts`)
5. Vector search + up to 5 lexical queries + up to 4 neighbor queries
6. `streamBuddyInteraction` including `withTransientRetry` (up to 2 attempts, each up to 15 s)

Only then does the actual SSE stream start. There is no `export const maxDuration` on
the route.

**Impact**
- High time-to-first-byte.
- On Vercel, risk of a function timeout before streaming starts.
- Slow Gemini retries leave the UI “dead” for a long time (typing dots only).

**Recommendation**
- Set `export const maxDuration = 60;` (or project-specific).
- Reduce the retry budget before opening the stream.
- Alternatively: open the SSE response immediately and send `sources`/`delta` afterward.

> **Second pass (Auto):** ✅ **confirmed**, but **underestimated**. The real killer
> is not only missing `maxDuration`, but that `embedQuery` shares the same
> `embedTexts` backoff as ingest (8 attempts, ~270 s sleep on 429) — see **CR-27**.
> `maxDuration` alone without a separate chat embed budget helps little.
> Chat `withTransientRetry` (~2×, max 15 s) is comparatively small.

---

### CR-08 🟠 N+1 / sequential DB round-trips

**Files:** `lib/ingest/store.ts:70-83`, `lib/search.ts:579-605`, `lib/search.ts:248-269`

| Location | Pattern | Effect |
|----------|---------|--------|
| `replaceChunks` | one `INSERT` per chunk in a `for` loop | long videos (e.g. 4h guide, > 1 MB JSON) → thousands of round-trips |
| `searchChunksByTerms` | one query per search term (up to 5) | 5 extra round-trips per chat message |
| `expandChunkNeighbors` | one query per seed (up to 4) | 4 extra round-trips per chat message |

**Impact**
Ingest takes longer than needed; chat latency adds up (insert + vector + 5 lexical
+ 4 neighbor + update ≈ 12+ sequential DB calls).

**Recommendation**
- Batch chunks with `INSERT ... SELECT * FROM unnest($1::text[], $2::vector[], …)`.
- Lexical search in one query: `WHERE lower(content) LIKE ANY($1)` and score in SQL.
- Neighbor ranges in one query with `OR` conditions or `chunk_index = ANY(...)`.

> **Second pass (Auto):** ✅ **confirmed**. Severity differs by site: `replaceChunks`
> is the real pain (hundreds of chunks × Neon HTTP round-trip). Lexical/neighbor are
> capped at 5 and 4. Bonus: vector and lexical search in `retrieveContextChunks` are
> independent but awaited sequentially.

---

### CR-09 🟠 Lexical search: acronyms as substring matches

**File:** `lib/search.ts:369,378-382,441`

```ts
const isAcronym = raw.length <= 4 && raw === raw.toUpperCase() && /[A-Z]/.test(raw);
...
return terms.some((t) => content.includes(t));
```

Acronyms from 2 characters are kept (e.g. `AI`) but pinning checks them as substrings.
`"ai"` then matches `"said"`, `"again"`, `"email"`, `"available"` … In
`finalizeContextHits()` arbitrary chunks get pinned as “lexical” and can crowd out
relevant window chunks.

**Impact**
Noisy context, potentially worse answers — especially on acronym questions
(AI, HR, PR, SEO …).

**Recommendation**
Use word boundaries (`/\bai\b/i` or Unicode property escapes), or only allow terms
with length ≥ 3 when pinning and treat acronyms separately.

> **Second pass (Auto):** ✅ **confirmed**. `searchChunksByTerms` filters to term
> length ≥ 5 and is less affected by the acronym case; pinning in
> `finalizeContextHits` / `hitMatchesQueryTerms` is. UI starter prompts with “AI”
> make this reachable in normal use.

> **Third pass:** ✅ **confirmed**. Same `includes` pin applies to any short kept
> token, not only acronyms. `not` is not a stopword and matches `another` /
> `note`; `use` matches `user`. Length ≥ 5 terms are the ones that also enter
> the SQL `LIKE` path (CR-30).

---

### CR-10 🟠 Lexical recall not multilingual

**File:** `lib/search.ts:365`

```ts
queryText.match(/[A-Za-z0-9äöüÄÖÜß]+/g)
```

The system prompt (`lib/chat.ts:27`) explicitly requires “Reply in the same language
as the user's latest message”. Lexical recall and keyword pinning only support Latin
characters including German umlauts. French accents (`é`, `à`), Cyrillic, Greek,
Turkish specials, etc. drop out entirely.

**Impact**
Non-English/German questions lose half of the retrieval strategy (lexical pinning),
leading to worse sources — even though reply language still works.

**Recommendation**

```ts
queryText.match(/[\p{L}\p{N}]+/gu)
```

> **Second pass (Auto):** ✅ **confirmed**. German umlauts are intentional — mainly
> other languages break. Vector retrieval (Gemini) stays multilingual; only the
> lexical half degrades. Stopwords/follow-up patterns are mostly English (+ a few DE acks).

> **Third pass:** ✅ **confirmed**, and the stopword gap is sharper than the
> character class. `QUERY_STOPWORDS` is English. Re-ran `queryTerms` on
> `"Was ist der Engpass in meinem Geschäft?"` →
> `["ist","der","engpass","meinem","geschäft"]` (`was` is dropped only because
> English “was” is listed). `ist` / `der` substring-pin (`list`, `order`, …).
> Tokens with length ≥ 5 (`meinem`, `nicht`, `haben`) also enter
> `searchChunksByTerms` and can be injected at distance 0.2. Vector search still
> carries the query. Umlauts themselves are already in the regex.

---

### CR-11 🟠 Ingest not crash-safe / not transactional

**Files:** `lib/ingest/ingest.ts:63-69`, `lib/ingest/store.ts:68-83`

```ts
const embedded = await embedChunks(drafts, embedder);
await store.replaceChunks({ ... });
```

All embeddings are held in memory; writes happen only at the end (`DELETE` + individual
`INSERT`s). If the process dies during embedding or insert, all progress is lost and
the video status may stay `processing`/`failed`; already deleted / partially inserted
chunks are not atomic.

The MVP plan explicitly asks for ingest “small batches + pacing” and “preferably
checkpoint-resume” (`BuddAI_MVP_Plan.md`, Decision 1.2). Checkpointing is missing.

**Impact**
Long videos must be fully re-embedded on every failure (Gemini cost, time, rate
limits). Partial DB state.

**Recommendation**
- Persist chunks in batches right after embedding.
- Store a resume point (e.g. `video_id` + `chunk_index`).
- Wrap `replaceChunks` in a transaction (or atomic `DELETE` + batch `INSERT`).

> **Second pass (Auto):** ✅ **confirmed**, with a mitigating nuance: search filters
> `status = 'ready'`, so partial chunks are not served. Still: a crash after `DELETE`
> destroys good data; re-ingesting a `ready` video flips to `processing` early and
> removes it from search; no `UNIQUE (video_id, chunk_index)` → concurrent ingest can
> duplicate. Checkpointing is still missing.

---

### CR-12 🟠 `db-migrate` SQL splitter is fragile

**File:** `scripts/db-migrate.ts:19-23`

```ts
const statements = schema
  .split(/;\s*\n/)
  .map((s) => s.replace(/--[^\n]*/g, "").trim())
  .filter((s) => s.length > 0);
```

**Problems**
- Comment claims “split on semicolons outside of dollar quotes” — there is no
  dollar-quote handling at all.
- `--` is also stripped **inside string literals**.
- Statements without `;` + newline are not split.
- No migration history/versioning; changes to existing tables (`ALTER TABLE`) are
  not covered.

**Impact**
Works for the current `schema.sql`; the next migration (e.g. extra column/index)
breaks or applies statements incorrectly.

**Recommendation**
One statement per file under `db/migrations/`, or a real tool
(Drizzle/Prisma/node-pg-migrate), or a `pg` client with multi-statement queries.

> **Second pass (Auto):** ✅ **confirmed** as a latent bug. Current `schema.sql` has
> no `$$` blocks / no `;` in strings — green today. The next function/DO migration
> would split mid-body. No transaction around the statement list.

---

### CR-13 🟠 Eval does not exercise the real multi-turn chain

**File:** `scripts/eval-chat-followup.ts:12-25`

`chatTurn()` only sends `message`, `priorUserMessage`, and `priorChunkIds`. The server
response includes an `interactionId` in the `done` event
(`app/api/chat/route.ts:210-216`) that drives the **real** multi-turn chain via
`previous_interaction_id`. The eval never reads or sends it back.

**Impact**
The test pretends to cover the multi-turn chain but only tests chunk-reuse logic.
Regressions in `previous_interaction_id`, restart behavior, or interaction history
go undetected.

Also dead variables: `t2blob` (`:80`) is computed but never used; `reuseHint`
(`:16,62`) is always `""`.

**Recommendation**

```ts
// parse done event and send on next turn
if (event === "done" && typeof payload.interactionId === "string") {
  interactionId = payload.interactionId;
}
...
body: JSON.stringify({ ..., previousInteractionId: interactionId })
```

Remove dead fields.

> **Second pass (Auto):** ✅ **confirmed**. Every turn therefore starts a fresh Gemini
> conversation. Also: URL hardcoded to `localhost:3000`; `retrieval_mode` is not
> exposed over SSE — asserting T3→T2 chunk reuse from client/eval is hard.

---

### CR-14 🟠 Client has no abort/cleanup

**File:** `components/chat-panel.tsx:338-355` (fetch from `:252`)

The `while (true) { await reader.read() }` loop has no `AbortController` and no
cleanup. On navigation/unmount the stream keeps running; `setMessages` is called on an
unmounted component. The user cannot cancel a hung/slow turn.

**Impact**
Memory/network resources linger; React warnings; no cancel UX.

**Recommendation**
Create an `AbortController` per request, pass `signal` to `fetch`, and `abort()` in a
`useEffect` cleanup or on a new send. Handle `AbortError` specially (silently) in
`catch`.

> **Second pass (Auto):** ✅ **confirmed**. No `AbortController`/`signal` in
> `components`/`app`/`lib`. `busy` blocks concurrent sends — impact is mainly
> unmount/navigation. Server-side counterpart: **CR-28** (no `cancel()` on the
> ReadableStream).

---

### CR-15 🟠 Error path leaves inconsistent chat state

**File:** `components/chat-panel.tsx:349-354` (context `:230-238`)

```ts
} catch (err) {
  setMessages((prev) => prev.filter((m) => m.id !== assistantId));
  setSendError(...);
}
```

On a stream error only the assistant message is removed. The just-sent **user message
stays** unanswered. `previousInteractionId` is not reset, and the next `sendMessage()`
uses the failed user message as `priorUserMessage` (`:230-232`).

**Impact**
After an error the next request can be enriched with the wrong context; the UI shows
an unanswered message with no retry.

**Recommendation**
Mark error state on the assistant/user message, offer a retry button, and handle
`previousInteractionId` deliberately (keep or reset depending on error type).

> **Second pass (Auto):** ⚠️ **partially confirmed**. User message stays and is reused
> as `priorUserMessage`: correct. Not resetting `previousInteractionId` is actually
> **right** (last successful Gemini thread; the failed turn id never reached the
> client). The real issue is pairing “failed user message + older `priorChunkIds`”
> plus missing retry / input already cleared.

---

### CR-16 🟡 Avatar never renders icon

**File:** `components/chat-panel.tsx:388-392`

```tsx
<Avatar className="size-12" size="lg">
  {buddy.icon ? null : (
    <AvatarFallback className="text-sm">{initials}</AvatarFallback>
  )}
</Avatar>
```

When `buddy.icon` is set, **nothing** is rendered — the avatar stays empty.
`AvatarImage` is never imported/used. Currently harmless because the seed sets
`icon = NULL`; once icons arrive (planned later), the UI fails silently.

**Recommendation**

```tsx
<Avatar className="size-12" size="lg">
  {buddy.icon ? <AvatarImage src={buddy.icon} alt={buddy.name} /> : null}
  <AvatarFallback className="text-sm">{initials}</AvatarFallback>
</Avatar>
```

> **Second pass (Auto):** ✅ **confirmed** (latent). `AvatarImage` exists in
> `components/ui/avatar.tsx` but is not imported in the chat panel. Seed: `icon = NULL`.

---

### CR-17 🟡 Error type via string match + internal leak

**Files:** `lib/buddies.ts:20`, `app/api/buddies/system/route.ts:14`

```ts
throw new Error("no system buddy — run seed (1.3)");
...
const status = message.includes("no system buddy") ? 404 : 500;
```

**Problems**
- Error type is detected via string match (breaks if the text changes).
- The internal message including “run seed (1.3)” is leaked to the client.

**Recommendation**
Throw a dedicated `SystemBuddyMissingError` (or `NotFoundError`) and map via
`instanceof` to 404; send a neutral message externally.

> **Second pass (Auto):** ✅ **confirmed**. Worse: other errors (e.g. missing
> `DATABASE_URL`) can also reach the client as raw messages on the same path.

---

### CR-18 🟡 Duplicate type definitions (client/server)

**Files:** `components/chat-panel.tsx:22-37`, `lib/buddies.ts:3-8`, `app/api/chat/route.ts:175-183`

`SystemBuddy` and `ChatSource` each exist separately on client and server. If the
server format changes (extra field, rename of `source` or `chunkId`), TypeScript on
the other side will not notice.

**Recommendation**
Shared `lib/types.ts` (or `app/api/types.ts`) with `SystemBuddy`, `ChatSource`,
`ChatRequest`, `SseEvent`, imported on both sides.

> **Second pass (Auto):** ✅ **confirmed**. `ChatSource` is typed on the client;
> the server builds the same shape inline without a shared type.

---

### CR-19 🟡 Ugly event cast in `onKeyDown`

**File:** `components/chat-panel.tsx:528-533`

```tsx
onKeyDown={(e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    void onSubmit(e as unknown as FormEvent);
  }
}}
```

A `KeyboardEvent` is cast to `FormEvent` only to call `sendMessage(input)`. That
bypasses type safety and is unnecessary.

**Recommendation**
Call `void sendMessage(input);` directly (or a shared `send()` helper).

> **Second pass (Auto):** ✅ **confirmed**. Pure style/type hygiene.

---

### CR-20 🟡 Dead code / unused exports & dependencies

**Files:** `lib/search.ts:54-56,621`, `package.json:24,29`,
`components/ui/input.tsx`, `components/ui/badge.tsx`

- `isShortFollowUp()` is only an unused alias of `isContinuingFollowUp()`.
- Lint warning in `lib/search.ts:621`: unused `_s` (`map(({ _score: _s, ...hit }) => hit)`).
- `lucide-react` is never imported (`package.json:24`).
- `Input` and `Badge` components are unused.
- `clsx`/`tailwind-merge` are only used by `lib/utils.ts`, which only
  `chat-panel.tsx` uses — everyone else uses the `cn` package.

**Recommendation**
Remove unused exports/dependencies; verify with `npx depcheck` or `knip` first.
Unused shadcn components may stay intentionally, but should then be documented as
registry stock.

> **Second pass (Auto):** ✅ **confirmed** (ESLint: `_s`, `t2blob`). Keeping shadcn
> stock (`Input`/`Badge`) is fine if documented.

---

### CR-21 🟡 Two parallel `cn` implementations

**Files:** `lib/utils.ts:1-6` vs. `components/ui/*.tsx`

```ts
// lib/utils.ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
```

All `components/ui/*` import `cn` from the `cn` package (`shadcn` base-nova) instead.
That means two merge engines in the project. As long as both behave the same it is
invisible — but Tailwind v4 edge cases can produce divergent styling.

**Recommendation**
Pick one source. Since UI components come from the registry, use package `cn`
everywhere; re-export from `lib/utils.ts`:

```ts
export { cn } from "cn";
```

and remove `clsx`/`tailwind-merge` if unused elsewhere.

> **Second pass (Auto):** ✅ **confirmed**. Consolidation is sensible, low urgency.

---

### CR-22 🟡 Stronger embed error handling + client singleton

**File:** `lib/embed.ts:27-33,60-77` (compare: `lib/chat.ts:56-110`)

`isRateLimited()` only checks `err.status` and the top-level message. `lib/chat.ts`
is much more thorough (`status`, `statusCode`, `cause`, `error.message`). The embed
path also only retries 429s, not 5xx/network errors.

`getClient()` creates a new `GoogleGenAI` instance on every call in both
`lib/embed.ts` and `lib/chat.ts`. For ingest that means one instance per batch.

**Impact**
Rare but real 429s can slip through unrecognized; unnecessary client creation.

**Recommendation**
Extract error detection from `lib/chat.ts` into a shared util and use it on both
paths; cache `GoogleGenAI` as a module singleton.

> **Second pass (Auto):** ⚠️ **partial / robustness gap**. Both halves (weaker
> detection + no singleton) are factually correct; nothing hard-breaks today. The
> larger related issue is **CR-27** (retry budget on the chat path), not client
> instantiation.

---

### CR-23 🟡 `.txt` transcript loader effectively dead, repo bloat

**Files:** `lib/ingest/transcript.ts:32-47`, `data/transcripts/`

The `.txt` branch synthesizes timestamps (`start = i`, `duration = 1`) — i.e.
factually wrong source citations. No seed/script path calls it:
`scripts/ingest.ts:115` and `scripts/count-chunks.ts:20-26` always use `.json`.
So the code is dead and would produce wrong YouTube timestamps if used.

Also both `.json` and `.txt` are committed under `data/transcripts/` (5.8 MB); the
`.txt` files are only a header + one long text line and can be fully regenerated from
`.json`. The `.json` files are inflated with `indent=2` (up to ~37k lines per video).

**Recommendation**
Either remove the `.txt` loader or clearly document it as an emergency fallback
without real timestamps (and mark the sources UI accordingly). Drop
`data/transcripts/*.txt` from the repo or gitignore generated data and reproduce via
`transcript:download`.

> **Second pass (Auto):** ⚠️ **partial**. “Effectively dead” + synthetic timestamps:
> confirmed. “Repo bloat” is relatively mild (~5.8 MB / 30 files) — cleanup more than
> a performance issue.

---

### CR-24 🟡 Model IDs are not validated

**Files:** `lib/chat.ts:5-6`, `lib/embed.ts:3`

```ts
export const CHAT_MODEL = "gemini-3.5-flash-lite";
export const CHAT_MODEL_FALLBACKS = ["gemini-3.1-flash-lite"] as const;
export const EMBEDDING_MODEL = "gemini-embedding-001";
```

IDs are hardcoded and never checked at startup/deploy. A typo or API rename only
shows up at runtime — as a generic “Buddy is busy” error that hides the root cause.

**Recommendation**
List/validate models once at startup (or in a health-check script) and log a clear
error. Or make them configurable via env vars: `CHAT_MODEL` /
`CHAT_MODEL_FALLBACKS` with defaults.

> **Second pass (Auto):** ✅ **confirmed**. Amplified by **CR-26**: a model 404 can
> be misread as a “chat too old” soft restart instead of failing clearly as a
> configuration error.

---

## 2b. New findings (second pass — Auto)

> This section exists **only** in the second pass. IDs CR-25–CR-30.

### CR-25 🔴 Arbitrary `buddyId` without auth/ownership

**File:** `app/api/chat/route.ts:120-123` (+ retrieval / `getChunksByIds`)

```ts
const buddyId =
  typeof body.buddyId === "string" && body.buddyId.trim()
    ? body.buddyId.trim()
    : await getSystemBuddyId();
```

**Problem**
The client controls `buddyId`. The server only checks “non-empty string” and casts
`::uuid` — **no auth, no ownership, no `kind` check**. Any caller can read chunks
for any buddy (via search/reuse); `sources` return excerpts.

**Impact**
Limited today (system buddy only). Once user buddies exist: direct cross-tenant read
access. Invalid UUIDs → Postgres error → 500 (see CR-06).

**Recommendation**
Ignore client `buddyId` and always use the system buddy, **or** bind ownership/
session + UUID regex. Mandatory before multi-buddy launch.

> **Second pass (Auto):** new · prioritize before user-buddy features.

---

### CR-26 🟠 `isExpiredInteractionError` too broad

**File:** `lib/chat.ts:112-122`

```ts
if (status === 404) return true;
return (
  msg.includes("not found") ||
  msg.includes("expired") ||
  …
);
```

**Problem**
Any HTTP 404 and any message containing “not found” triggers soft restart
(“Your previous chat is too old”), including a bad model ID or other not-found
errors. The user loses context; the root cause is obscured.

**Impact**
Wrong UX diagnosis; hard to debug together with CR-03/CR-24. A model 404 on the
primary model is not treated as “try next model” in the fallback loop (only
transient errors are) — it is misread as expired outside.

**Recommendation**
Narrower heuristic (explicit interaction / previous_interaction error codes or
message patterns). Handle model-not-found separately and log clearly.

> **Second pass (Auto):** new · closely related to the soft-restart idea (section 3).

> **Third pass:** ❌ **runtime claim contradicted.** The helper is too broad in
> isolation, but create-time errors never reach it. `withTransientRetry`
> (`lib/chat.ts:167-174`) turns every non-429 failure — including HTTP 404 —
> into `ChatUpstreamError` status **503** and the text “high demand”. Status 503
> makes `isTransientGeminiError` true, so the model loop **does** try the
> fallback (CR-26 says it does not). The outer catch then returns immediately:
>
> ```ts
> if (err instanceof ChatUpstreamError) throw err; // lib/chat.ts:291
> if (!isExpiredInteractionError(err)) throw err;  // never reached
> ```
>
> Stream `error` events are also `ChatUpstreamError` (status 502) and take the
> same early return. Dropping the `instanceof` line would still not restart:
> the original “not found” / “expired” text was already replaced.
> A model 404 is therefore **not** misread as an expired chat. It is misread as
> capacity, and the fallback model is tried. The user-visible bug is **CR-31**.
> Narrowing this helper is only useful after CR-31 preserves the original error.

---

### CR-27 🟠 Embed retry budget on the chat path (~270 s)

**File:** `lib/embed.ts:59-81` (used by `embedQuery` in `app/api/chat/route.ts`)

```ts
const maxAttempts = 8;
let delayMs = 6000;
// … delayMs = Math.min(delayMs * 2, 60_000)
```

**Problem**
Ingest backoff (8 attempts, delays 6→12→24→48→60→60→60 s ≈ **~270 s sleep**) also
applies to live-chat `embedQuery`. A 429 before the stream can block the function for
minutes — often longer than Vercel default timeouts. The DB insert and rate-limit
token are already consumed by then.

**Impact**
Hung UI, timeouts without a stream, unnecessary Gemini/DB cost. Amplifies CR-07.

**Recommendation**
Separate budgets: chat 1–2 retries / short delays; ingest keeps the long budget.
Optional dedicated wrapper for `embedQuery`.

> **Second pass (Auto):** new · prioritize together with CR-07.

---

### CR-28 🟠 No server cancel on client disconnect

**File:** `app/api/chat/route.ts:186-228` (ReadableStream without `cancel`)

**Problem**
The SSE `ReadableStream` has no `cancel()` handler; the request `signal` is not
passed through to Gemini. If the client aborts (navigation, tab close, AbortController
after CR-14), the upstream stream keeps running; DB `UPDATE` and further tokens still
accrue. `controller.enqueue` after close can throw.

**Impact**
Cost on abort; resource leaks; noisy errors in stream `catch`/`finally`.

**Recommendation**
Add `cancel()` on the stream; pass AbortSignal upstream where possible; after
disconnect do no further Gemini/DB writes. Fix together with CR-14 (client abort).

> **Second pass (Auto):** new · server counterpart to CR-14.

---

### CR-29 🟡 Rate limit consumed before body validation

**File:** `app/api/chat/route.ts:72-85`

**Problem**
`takeToken` runs **before** JSON parse and message validation. Broken requests
(invalid JSON, empty message, oversized body) count against the IP limit and can
block legitimate users — especially with spoofable XFF (CR-04).

**Recommendation**
Validate the body first (400s), then rate-limit — or do not count invalid requests
(or count them separately/more aggressively).

> **Second pass (Auto):** new · small ops/abuse detail for CR-04/CR-06.

---

### CR-30 🟡 Unindexed lexical `LIKE` scans

**File:** `lib/search.ts` (`searchChunksByTerms`, `lower(c.content) LIKE '%'||…`)

**Problem**
Parameterized queries → **no** SQL injection. But `LIKE '%term%'` on `lower(content)`
is a full scan, up to 5× per chat request. Scales poorly linearly with corpus size.

**Recommendation**
`pg_trgm` / GIN or `tsvector`/full-text; or lean scoring more on vectors and bound
lexical.

> **Second pass (Auto):** new · medium-term with CR-08/CR-09.

---

## 2c. Third pass — contradiction and new findings

> Re-read of the current code. CR-01–CR-25 and CR-27–CR-30 stand.
> One second-pass runtime claim does not.

### CR-26 — what is wrong

The second pass says any HTTP 404 / “not found” triggers a soft restart, and that
a model 404 is **not** tried as the next model but is misread as “chat too old”.

What the code does instead (`lib/chat.ts`):

1. `withTransientRetry` catches **every** `interactions.create()` failure. Only an
   original status 429 stays 429. Everything else is rethrown as
   `ChatUpstreamError` with status **503** and message
   `Buddy is busy right now (… high demand)`.
2. That status 503 is transient, so the model loop **continues** onto
   `CHAT_MODEL_FALLBACKS` with the same `previous_interaction_id`.
3. When both models fail, the error is a `ChatUpstreamError`. The outer catch
   rethrows those **before** `isExpiredInteractionError` (line 291).
4. The helper would also not match the rewritten error: status is 503, and the
   original “not found” / “expired” text is gone.

So the heuristic is too broad **as a function** (that part of CR-26 is true) and
**dead on the create path** (the impact paragraph is not). Stream `error` events
are `ChatUpstreamError` status 502 and hit the same early return. The client
notice for “previous chat is too old” never arrives from these failures.

### CR-31 🟠 Soft restart unreachable; non-429 errors relabeled “high demand”

**File:** `lib/chat.ts:167-174`, `:269-294`

**Impact**
An expired `previous_interaction_id` does not open a fresh thread. The user sees
a hard “high demand” error, and the client drops the assistant bubble (CR-15).
A bad model id is not diagnosed as config (CR-24): it is treated as capacity, the
fallback model is tried (useful only if that id is valid), and if both fail the
cause is hidden. Same masking for 400/401 from `create()`.

**Recommendation**
- Preserve original status and message. Emit `ChatUpstreamError` 503/429 only for
  real transient failures.
- On an expired/invalid `previous_interaction_id`, restart **before** model
  fallback, and only if no delta was sent (otherwise this collides with CR-03).
- Only then narrow `isExpiredInteractionError` (the still-valid half of CR-26).

> **Third pass:** new · replaces CR-26 as the fix to schedule. Do it with CR-03;
> both live in `openAndConsume`.

---

### CR-32 🟡 Analytics UPDATE after a finished answer wipes it

**File:** `app/api/chat/route.ts:202-216`, `components/chat-panel.tsx:349-351`

**Problem**
`streamBuddyInteraction` emits every delta first. The handler then
`UPDATE`s `chat_user_inputs` and only afterwards sends `done`. If that update
throws, the stream sends `error` and never `done`. The client treats any `error`
as failure and removes the assistant message — including a complete, already
rendered answer. `previousInteractionId` stays on the previous thread.

**Impact**
A bookkeeping failure after a successful Gemini call discards the reply the user
already saw and already paid for. Uncommon (the insert of the same row just
succeeded), so Low rather than a standing outage.

**Recommendation**
Send `done` even when the analytics update fails (log the update error), or do
not delete an assistant message that already has content. Distinct from CR-15:
there the turn never finished; here it did.

> **Third pass:** new · handle next to CR-15.

---

### Third-pass notes on findings that still hold

| ID | Third pass |
|----|------------|
| CR-04 | ✅ Spoofing the leftmost `x-forwarded-for` hop is the right priority. Map growth matters on a long-lived Node process; on Vercel it is secondary, as the second pass said. |
| CR-08 | ✅ `replaceChunks` is the expensive site. Neighbor reads are extra round-trips, not full scans: `chunks_video_id_idx` exists. Lexical `LIKE` is the scan (CR-30). |
| CR-11 | ✅ No `UNIQUE (video_id, chunk_index)` in `db/schema.sql`. Search really does require `status = 'ready'`. |
| CR-12 | ✅ Latent. Current `schema.sql` is idempotent (`IF NOT EXISTS`) and has no `$$`, so a re-run of this file is safe. The splitter comment is still false. |
| CR-13 | ✅ No `previousInteractionId` is parsed or sent. Extra: the eval never flushes the leftover SSE buffer after `reader.read()` returns done; `chat-panel.tsx` does. A trailing frame can be dropped. |
| CR-14 | ✅ No `AbortController`. `busy` is React state, so two submits in the same tick can both pass the guard. “React warning on unmounted setState” is weak on React 19; the cost is the open Gemini stream (CR-28). |
| CR-15 | ⚠️ Partial rating stands. Not clearing `previousInteractionId` is correct. Add CR-32 for the post-success wipe. |
| CR-25 | ✅ Client `buddyId` is only checked as a non-empty string. `buddies.owner_id` and `kind` exist in the schema and are never read on the chat path. 🔴 is the right gate **before user buddies**. Today there is one public system buddy and the corpus is the product, so this is not a current cross-tenant breach. `priorChunkIds` plus a short ack (`"yes"`) already loads arbitrary chunk ids for that buddy (6 per request). |
| CR-27 | ✅ Sleep budget is exactly 6+12+24+48+60+60+60 = **270 s**, and only after seven recognized 429s. A single 429 sleeps 6 s. Either way the chat path should not share the ingest budget. `maxDuration` without that split does not help. |
| CR-02, CR-05, CR-06, CR-16–CR-24, CR-28–CR-30 | ✅ No contradiction at third pass. **CR-02 later fixed (2026-12-09):** `@theme` and `:root` now use `var(--font-geist-sans)`. Mono wiring was already fine. |

---

## 3. What is already done well

- **Clear layering:** Ingest (`lib/ingest/`) is a pipeline with interfaces
  (`Embedder`, `IngestStore`) and is therefore testable/swappable.
- **SSE protocol** (`sources` → `delta*` → `done`/`error`) is consistent on server
  and client; `consumeSseBuffer()` correctly handles incomplete frames across chunk
  boundaries.
- **Retrieval is much more thoughtful than pure vector search:** distance bands,
  cross-video filter, diversify, forward-expand, and lexical pinning are cleanly
  encapsulated and individually exported. The 44 retrieval evals are green.
- **Soft restart** is implemented as intended in the client (`done.restarted` →
  notice) and sketched on the server (`isExpiredInteractionError` → fresh
  `openAndConsume`). The create-path does not reach that branch — see **CR-31**.
- **SQL is parameterized throughout** (tagged templates, `::uuid`, `::vector`) —
  no obvious injection risks.
- **Next 16 specifics** are correct: `connection()` in the buddy route for Cache
  Components, `LayoutProps<"/">`, dynamic route handlers.
- **Chat stream error handling** is solid on the client: non-SSE responses are read
  as JSON errors, `error` events throw, missing `done` is detected.

> **Second pass (Auto):** Positive list is fair and confirmed. Additions:
> - No XSS path found (`react-markdown` without `rehype-raw`, no
>   `dangerouslySetInnerHTML` in app code).
> - Secrets not in the repo (`.env*` gitignored; only `process.env`).
> - Soft-restart **idea** is good — detection is too broad (**CR-26**).

> **Third pass:** The rest of the list still holds, including parameterized SQL
> and the two-route surface (`/api/chat`, `/api/buddies/system`). The soft-restart
> bullet does not: the idea and the client notice are real; the server does not
> perform the restart for create failures (**CR-31**). CR-26’s “too broad”
> applies to the helper, not to what users hit today. `react-markdown` v10 still
> does not render raw HTML; remote markdown images are a separate, minor issue.

---

## 4. Recommended order (roadmap)

> **Second pass (Auto):** Largely keeps the initial-review order; CR-02 severity
> down; CR-27 with CR-07; CR-25 before multi-buddy; CR-28 with CR-14.

> **Third pass:** Schedule **CR-31** with CR-03 (same loop). Do not schedule
> “narrow CR-26” on its own — the helper is unreachable until errors keep their
> original status. CR-32 rides with CR-15.

> **Status update (2026-12-09):** **CR-02** done; renumber Immediate items.

### Done
- **CR-02** Font wiring — fixed 2026-12-09 (`--font-sans` → `var(--font-geist-sans)`).

### Immediate (quick wins, < 1 h)
1. **CR-05** Gate logging behind `DEBUG_GEMINI`.
2. **CR-06** JSON/UUID validation → 400.
3. **CR-20** Remove lint warnings and obvious dead exports.
4. **CR-29** Rate-limit only after validation *(new, Auto)*.

### Near term (1–2 days)
5. **CR-01** Fix follow-up classification + new eval cases with `priorChunkIds`.
6. **CR-03 + CR-31** Block model fallback after the first delta, and stop rewriting non-429 create errors as “high demand” so expired threads actually restart.
7. **CR-04** Move rate limit to KV/Redis (trusted IP; spoofing).
8. **CR-07 + CR-27** Set `maxDuration` **and** split the chat embed retry budget.
9. **CR-13** Extend eval with the real `interactionId` chain.
10. **CR-15/CR-32/CR-14/CR-28** Chat state on error (including a finished answer), cancel on client **and** server disconnect.
11. **CR-26** Narrow the expired-interaction heuristic **after** CR-31, once the original error is visible *(not a standalone fix)*.
12. **CR-25** Ignore `buddyId` or enforce ownership — at latest before user buddies.

### Medium term (architecture/performance)
13. **CR-08** Batch inserts and combined queries.
14. **CR-11** Checkpoint/resume + transaction in ingest.
15. **CR-09/CR-10** Lexical matching (word boundaries, Unicode).
16. **CR-12** Put migrations on a solid footing.
17. **CR-18/CR-21/CR-22** Consolidate types and utilities.
18. **CR-30** Trigram/FTS for lexical *(new, Auto)*.

---

## 5. Appendix: checks run

### Initial review

```bash
npx tsc --noEmit                 # 0 errors
npx eslint                       # 0 errors, 2 warnings
npx next build                   # succeeded, all routes as expected
```

**ESLint warnings in detail**

```
lib/search.ts:621:21        '_s' is defined but never used
scripts/eval-chat-followup.ts:80:9  't2blob' is assigned a value but never used
```

**CR-01 reproduction**

```bash
npx tsx -e "import { isContinuingFollowUp } from './lib/search.ts';
for (const m of ['What is LTV?','What is CAC?','What is SaaS?','What is AI?']) \
  console.log(m, isContinuingFollowUp(m));"
# → all true (unexpected)
```

**CR-02 evidence (at review time)**

```bash
grep -o -- '--font-sans:[^;}]*' .next/static/chunks/*.css
# → --font-sans:var(--font-sans)
```

**CR-02 resolution (2026-12-09)**

```css
/* app/globals.css — @theme inline */
--font-sans: var(--font-geist-sans);
--font-heading: var(--font-geist-sans);
```

### Second pass (Auto) — also run

```bash
# CR-01 reconfirmed
npx tsx -e "import { isContinuingFollowUp } from './lib/search.ts';
for (const m of ['What is LTV?','What is CAC?','What is SaaS?','What is AI?',
  'yes','tell me more','Why should I sell to rich people first?'])
  console.log(JSON.stringify(m), isContinuingFollowUp(m));"
# → LTV/CAC/SaaS/AI/yes/tell me more = true
# → long new question = false

npx eslint   # warnings unchanged: _s, t2blob
```

Code for CR-03–CR-30 was manually read and checked against `lib/chat.ts`,
`lib/embed.ts`, `lib/rate-limit.ts`, `lib/search.ts`, `app/api/chat/route.ts`,
`components/chat-panel.tsx`.

### Third pass — also run

```bash
bun -e "
import { isContinuingFollowUp, queryTerms } from './lib/search.ts';
for (const m of ['What is LTV?','Was ist LTV?','Was ist CAC?',
  'Why should I sell to rich people first?',
  'Was ist der Engpass in meinem Geschäft?'])
  console.log(JSON.stringify(m), isContinuingFollowUp(m), queryTerms(m));
"
# "What is LTV?" / "Was ist LTV?" / "Was ist CAC?" → followUp true
# long EN question → false
# long DE question → false, terms include ist, der, meinem, geschäft
```

CR-31 was traced through `withTransientRetry` → model loop → outer catch in
`lib/chat.ts` (no live Gemini call). Schema checked for `owner_id`,
`chunks_video_id_idx`, and the missing `(video_id, chunk_index)` unique key.

### Second pass — short verdict

| Category | Result |
|----------|--------|
| Initial review CR-01–CR-24 wrong? | No — none contradicted |
| Severity/nuance corrected | CR-02 ↓; CR-04/CR-07/CR-11 nuances; CR-15/22/23 partial |
| Newly added | CR-25–CR-30 |
| Initial-pass review quality | High; gaps mainly auth/ops/disconnect/embed budget |

### Third pass — short verdict

| Category | Result |
|----------|--------|
| Second pass CR-25–CR-30 wrong? | **CR-26 runtime story, yes.** CR-25 and CR-27–CR-30 hold |
| Section 3 soft-restart bullet | Intent only; create path does not restart (**CR-31**) |
| Newly added | CR-31, CR-32 |
| Still the top correctness fix | **CR-01**, then **CR-03** together with **CR-31** |

### Status update (2026-12-09) — short verdict

| Category | Result |
|----------|--------|
| What changed | **CR-02** only — font wiring fixed; Geist applied |
| Other findings | Unchanged; not re-verified in this update |
| Next priority | Still **CR-01**, then **CR-03** + **CR-31** |
