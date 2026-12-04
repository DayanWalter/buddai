# BuddAI – Implementation Plan

## Project overview (read first — for a new session)

**What it is:** **BuddAI** is an AI **buddy** platform. Users chat with a buddy whose knowledge comes from **video transcripts** (chunk → embed → retrieve → answer with sources/timestamps). Distinct from keyword/whole-file advisors: **RAG over Neon pgvector**, paraphrased answers.

**Where we are:** **Priority 1 (shippable MVP)** is the active scope. Architecture and product decisions are locked in this file; app code is still largely the Next.js scaffold (`app/`) — **implementation of P1 is next**. Open questions from the plan walk / review are treated as **answered** in the decision blocks below (custom Buddy icon asset still open later; **8bitcn Avatar placeholder** is locked for MVP UI).

**Product sequence (short):** (1) **MVP** — open site, no login, one system buddy chats over one seed transcript. (2) **After MVP** — session buddies + video + **ephemeral cleanup**; **Auth** only to **keep** a buddy permanently.

**Core decisions (locked):**

| Topic | Decision |
|--------|----------|
| DB | **Neon Postgres + pgvector**, wired **immediately** in P1 (schema, env, migrate, search) |
| Embeddings | **`gemini-embedding-001`**, **`vector(1536)`**, HNSW + cosine (`<=>`); L2-normalize after truncate |
| Chat model | **`gemini-3.5-flash-lite`** via **Interactions API** (`@google/genai`), **`store: true`** + `previous_interaction_id` |
| Analytics | **Every user input** also stored in Neon (`chat_user_inputs`); Interactions ≠ warehouse |
| UI | **[8bitcn/ui](https://www.8bitcn.com/)** for the whole chat surface (shadcn registry, retro look) |
| Seed buddy | Name **`Buddy`** (`kind: system`); **one** video: *13 Years Of Brutally Honest Business Advice in 90 Mins* (Hormozi), YouTube ID **`KhFlD54nQrY`** |
| Auth | **None in MVP** — open access, immediate chat |
| Post-MVP | Session buddies + video; auto-delete if no account (**ephemeral cleanup**); Auth to retain |

**Stack snapshot:** Next.js **16** App Router, React 19, Tailwind **4**, bun; Gemini for embed + chat; Neon for vectors + analytics.

**What to do next:** Implement **Priority 1** in order — **1.1** Neon/schema → **1.2** ingest library → **1.3** seed (`Buddy` + Hormozi transcript) → **1.4** chat API → **1.5** 8bitcn UI → **1.6** smoke + deploy. Do **not** build Auth, session buddies, or the job runner in M1 (architecture only where noted). Details, SQL sketches, and API flows live in the sections below; prefer locked **Decision** bullets over older wording if anything conflicts.

---

Based on [BuddAI_Overview.md](BuddAI_Overview.md). Current state: Next.js scaffold in [app/](app/) without chat/DB/ingest. MVP system-buddy seed (locked): **one** Hormozi video — *13 Years Of Brutally Honest Business Advice in 90 Mins* (`KhFlD54nQrY`, see 1.3).

**Defaults (locked in):** Gemini for embeddings + answers; Neon Postgres + pgvector; one shared ingest library for the script and later UI jobs. Embeddings: **`gemini-embedding-001`**, **`vector(1536)`** (not full 3072), HNSW + cosine (`vector_cosine_ops`). Chat UI (1.5): **[8bitcn/ui](https://www.8bitcn.com/)** (retro; not default shadcn styling).

**Working rule:** When walking open points in this plan with Dayan, record his statement or decision **next to that step in this file** so nothing is forgotten.

```mermaid
flowchart LR
  subgraph mvp [MVP_open_access]
    Schema --> IngestScript
    IngestScript --> ChatAPI
    ChatAPI --> ChatUI
  end
  subgraph after [After_MVP_Auth_own_buddies]
    Auth --> OwnBuddies
    OwnBuddies --> VideosUI
  end
  mvp --> after
```

### System architecture (MVP)

Where the UI lives, where the request crosses into the server, and where data persists (locked stack).

```mermaid
flowchart TB
  subgraph client ["Frontend — Browser"]
    UI["Next.js App Router pages<br/>app/page.tsx + 8bitcn components<br/>Chat UI only — no secrets, no buddy UUID hardcoded"]
  end

  subgraph edge ["Backend — same Next.js app server-side"]
    GET["GET /api/buddies/system"]
    POST["POST /api/chat"]
    LIB["lib/: db, search, embed, ingest<br/>scripts/: migrate, ingest seed CLI"]
  end

  subgraph data ["Database"]
    NEON["Neon Postgres + pgvector<br/>buddies · videos · chunks vector 1536<br/>chat_user_inputs · HNSW cosine"]
  end

  subgraph external ["External APIs"]
    GEM_E["Gemini Embeddings<br/>gemini-embedding-001 @ 1536"]
    GEM_C["Gemini Interactions<br/>gemini-3.5-flash-lite · store true"]
  end

  UI -->|"HTTP JSON"| GET
  UI -->|"HTTP JSON · message · previousInteractionId · buddyId"| POST
  GET --> LIB
  POST --> LIB
  LIB -->|"SQL"| NEON
  LIB -->|"embed query / chunks"| GEM_E
  LIB -->|"answer + previous_interaction_id"| GEM_C
```

**Read as:** Browser hosts the **8bitcn** chat UI. Every chat/buddy call is an **HTTP hop** into **Next.js Route Handlers** (the backend boundary — same deployment, server-only code). Persistence is **Neon Postgres with pgvector**; Gemini is called only from the server for embeddings and Interactions chat.

---

## Priority 1 – Working core (shippable MVP)

Goal: One fixed buddy, ask questions, answers with sources/timestamps. **Estimate: 3–5 person-days.**

**Execution rule (Priority 1 / MVP only):** Each implementation step (**1.1**, **1.2**, **1.3**, **1.4**, **1.5**, **1.6**) gets its **own single git commit**. Do **not** bundle multiple steps into one commit. This rule applies **only** to Priority 1 / the MVP — not to later phases unless restated.

**Execution rule (ingest / embed — all priorities):** Gemini Free Tier ≈ **100 embeds/min**. Every transcript upload must use **small batches + pacing under that RPM**, **heartbeat logs during 429 backoff**, and preferably **checkpoint-resume** so a stopped ingest continues instead of restarting. Full detail: Decision under **1.2** (*embed rate limits / seed reliability*).

**Product sequence (locked — read this first for Auth / ephemeral timing):**

1. **MVP (now / Priority 1)** — **Open access.** Main buddy (= test buddy `Buddy`, seeded with the Hormozi video) is available. Anyone lands on the site and chats **without login**. No Auth, no user-created buddies, no ephemeral cleanup in the MVP.
2. **Next step after the MVP** (once the test buddy works) — Users **without an account** may create **session-based buddies**, upload a video, and chat with that knowledge. **Auth** sits in this same post-MVP phase so a user who **creates an account** can **keep** their buddy permanently. **Ephemeral cleanup** (definition locked below): if they never sign up, session buddy + all related data are **auto-deleted**. Not MVP scope — the follow-on step after M1.

**Design constraint (forward compatibility):** Schema/`buddyId` in Priority 1 must already allow step 2 without a rewrite (`kind`, nullable `owner_id`, buddy-scoped chat, shared ingest, cascade deletes). Do not hard-wire “one buddy forever” into the data model; the MVP *surface* is a single system buddy.

| Step | What | Effort |
|------|------|--------|
| **1.1 Neon + schema** | Project/branch, `pgvector`, tables `buddies`, `videos`, `chunks` (incl. embedding index, status fields). Env: `DATABASE_URL`, `GEMINI_API_KEY`. | ~0.5 day |
| **1.2 Ingest library** | One pipeline in e.g. `lib/ingest/`: (1) normalize ID → (2) read transcript → (3) chunk + timestamps → (4) embed → (5) DB + status `ready`/`failed`. | ~1–1.5 days |
| **1.3 Seed script** | `scripts/ingest.ts`: create system buddy, ingest **one** locked Hormozi seed video through the pipeline (see decision below). | ~0.5 day |
| **1.4 Chat API** | `POST /api/chat`: multi-turn `{ message, previousInteractionId?, buddyId }` → embed latest → top-k chunks → Interactions API (`gemini-3.5-flash-lite`) + context → `{ answer, sources[], interactionId }`. | ~1 day |
| **1.5 Chat UI** | Replace [app/page.tsx](app/page.tsx) with **8bitcn**-based chat: load system buddy via **`GET /api/buddies/system`**, message history, answer + sources/timestamps. No editing; no hardcoded buddy ID. | ~0.5–1 day |
| **1.6 Smoke test + deploy** | Manual smoke questions below → matching sources / honest “don’t know”; Vercel + Neon env; README start command. | ~0.5 day |

**Decisions (Priority 1)**

- **1.1 Neon + schema:** **Do immediately in the first Priority 1 pass** (no longer deferred). Dayan: Neon with **pgvector** is wired from the start — project/branch, env (`DATABASE_URL`, `GEMINI_API_KEY`), `db/schema.sql` + migrate script, `lib/db.ts` / `lib/search.ts`, and the vector store are **part of Priority 1 from day one**, before seed/chat ship on top. Architecture remains robust for P2/P3, but schema and DB are not postponed.

  **Decision (embeddings / `vector` column — locked):** Use **`gemini-embedding-001`** with **`output_dimensionality: 1536`** (truncate from the model default 3072). Store as **`vector(1536)`**. Index with **HNSW** and **cosine similarity** (`vector_cosine_ops` / query `<=>`). Rationale: Neon/pgvector HNSW on the plain `vector` type supports **at most 2000 dimensions**; 1536 is Google’s recommended Matryoshka size in that band and is the chosen solution (do not store full 3072 on `vector` for HNSW). Never mix embedding models or dims in one column; query embeddings must use the same model + 1536. If truncating below 3072 with `gemini-embedding-001`, **L2-normalize** vectors before insert/search (required for reliable cosine).

  **Build path (1.1 first) — implement Neon properly now**  
  Sources: [Connect Next.js](https://neon.com/docs/guides/nextjs), [pgvector](https://neon.com/docs/extensions/pgvector), [Store embeddings](https://neon.com/guides/generate-embeddings-store-postgres-pgvector) (as of 2026-11).  
  Do these steps **in order at the start of Priority 1**. Column dim is locked: **`vector(1536)`** with `gemini-embedding-001` (must match model; never mix models in one column).

  #### Step A — Env files

  | File | Action |
  |------|--------|
  | `.env.local` | Create (gitignored). App runtime. |
  | `.env.example` | Create/update. Commit without secrets. |

  ```bash
  # optional: neon login && neon link   # writes DATABASE_URL into .env.local
  # or paste pooled connection string from Console → Connect
  ```

  ```env
  # .env.local
  DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler/neondb?sslmode=require
  GEMINI_API_KEY=

  # optional for migrations / CREATE INDEX if pooler misbehaves:
  # DATABASE_URL_DIRECT=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require
  ```

  ```env
  # .env.example — only secrets/connection; NO DEFAULT_BUDDY_ID (system buddy = DB lookup)
  DATABASE_URL=
  GEMINI_API_KEY=
  ```

  Deploy: set the same keys on Vercel (`.env.local` is not deployed). Use the **pooled** (`-pooler`) URL for the Next.js app.

  #### Step B — Driver package + `lib/db.ts`

  ```bash
  bun add @neondatabase/serverless
  # or: npm install @neondatabase/serverless
  ```

  | File | Action |
  |------|--------|
  | `lib/db.ts` | **Create.** Shared Neon SQL client (server-only). |

  ```ts
  // lib/db.ts
  import { neon } from "@neondatabase/serverless";

  if (!process.env.DATABASE_URL) {
    console.warn("DATABASE_URL is not set: add it to .env.local");
  }

  export const sql = neon(process.env.DATABASE_URL!);
  ```

  Import only from Route Handlers / Server Actions / scripts — never from `'use client'` files.

  #### Step C — Schema migration (pgvector + tables + index)

  | File | Action |
  |------|--------|
  | `db/schema.sql` | **Create.** Idempotent SQL for extension + tables + indexes. |
  | `scripts/db-migrate.ts` | **Create.** Runs schema against Neon (use direct URL if needed). |

  Prefer: load seed data first, then create the HNSW index (faster). For empty MVP, index-after-create is fine.

  ```sql
  -- db/schema.sql
  CREATE EXTENSION IF NOT EXISTS vector;

  CREATE TABLE IF NOT EXISTS buddies (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL,
    icon       text,
    kind       text NOT NULL CHECK (kind IN ('system', 'user')),
    owner_id   text,  -- nullable forever until late accounts; unused in MVP
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS videos (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    buddy_id     uuid NOT NULL REFERENCES buddies(id) ON DELETE CASCADE,
    url          text NOT NULL,
    video_id     text NOT NULL,
    title        text,
    status       text NOT NULL CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
    error        text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    UNIQUE (buddy_id, video_id)
  );

  CREATE TABLE IF NOT EXISTS chunks (
    id          bigserial PRIMARY KEY,
    video_id    uuid NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    content     text NOT NULL,
    embedding   vector(1536),  -- gemini-embedding-001 @ 1536 (HNSW on vector: max 2000 dims)
    start_ms    int,
    end_ms      int,
    chunk_index int NOT NULL
  );

  CREATE INDEX IF NOT EXISTS chunks_video_id_idx ON chunks (video_id);
  -- Cosine distance (<=>) — create after seed when possible:
  CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
    ON chunks USING hnsw (embedding vector_cosine_ops);

  -- Analytics / product improvement (1.4): user inputs always land here; Gemini Interactions ≠ our warehouse
  CREATE TABLE IF NOT EXISTS chat_user_inputs (
    id              bigserial PRIMARY KEY,
    buddy_id        uuid REFERENCES buddies(id) ON DELETE SET NULL,
    message         text NOT NULL,
    interaction_id  text,          -- Gemini Interaction id for this turn (nullable if call failed)
    previous_interaction_id text,  -- client-supplied chain id, if any
    created_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS chat_user_inputs_created_at_idx ON chat_user_inputs (created_at DESC);
  ```

  ```bash
  # apply schema (example)
  bun run scripts/db-migrate.ts
  # or: neon psql < db/schema.sql
  ```

  ```ts
  // scripts/db-migrate.ts (sketch)
  import { readFileSync } from "fs";
  import { neon } from "@neondatabase/serverless";

  const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!;
  const sql = neon(url);
  const schema = readFileSync("db/schema.sql", "utf8");
  // Split/run statements as needed for the driver, or use neon psql for multi-statement SQL
  await sql(schema); // adjust if driver needs one statement at a time
  console.log("schema applied");
  ```

  Confirm extension:

  ```sql
  SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';
  ```

  #### Step D — Insert embeddings (used by ingest later)

  | File | Action |
  |------|--------|
  | `lib/embed.ts` | **Create later with 1.2** — Gemini → `number[]` of length **1536** (`gemini-embedding-001`, `output_dimensionality: 1536`). |
  | ingest path | Writes rows into `chunks` after embed. |

  ````ts
  // insert sketch (inside ingest, server-side)
  await sql`
    INSERT INTO chunks (video_id, content, embedding, start_ms, end_ms, chunk_index)
    VALUES (
      ${videoId},
      ${content},
      ${JSON.stringify(embedding)}::vector,
      ${startMs},
      ${endMs},
      ${chunkIndex}
    )
  `;
  ````

  #### Step E — Similarity search helper

  | File | Action |
  |------|--------|
  | `lib/search.ts` | **Create.** Buddy-scoped top-k by cosine distance. |

  ````ts
  // lib/search.ts
  import { sql } from "@/lib/db";

  export async function searchChunks(opts: {
    buddyId: string;
    queryEmbedding: number[];
    limit?: number;
  }) {
    const limit = opts.limit ?? 3; // MVP default top-k = 3
    const embedding = JSON.stringify(opts.queryEmbedding);

    return sql`
      SELECT
        c.id,
        c.content,
        c.start_ms,
        c.end_ms,
        c.chunk_index,
        v.video_id AS source_video_id,
        v.title AS source_title,
        c.embedding <=> ${embedding}::vector AS distance
      FROM chunks c
      JOIN videos v ON v.id = c.video_id
      WHERE v.buddy_id = ${opts.buddyId}
        AND v.status = 'ready'
      ORDER BY distance
      LIMIT ${limit}
    `;
  }
  ````

  Chat API (1.4) will: embed the question with **`gemini-embedding-001` @ 1536** → `searchChunks` → prompt LLM with those rows as context + sources.

  #### Checklist (1.1 done when)

  - [ ] `.env.local` + `.env.example` have `DATABASE_URL` / `GEMINI_API_KEY`
  - [ ] `lib/db.ts` works from a Route Handler (`SELECT 1` or `SELECT version()`)
  - [ ] `db/schema.sql` applied: `vector` extension, `buddies` / `videos` / `chunks` with `vector(1536)`, HNSW `vector_cosine_ops`, `chat_user_inputs`
  - [ ] `lib/search.ts` returns rows for a known buddy (after seed in 1.3)

- **1.2 Ingest library:** Architecture first — **no implementation code until the plan for this step is agreed.** Dayan: finish the plan before writing code; premature `lib/ingest/*` drafts were removed from the workspace.

  **Architecture (shared ingest — five phases)**  
  One pipeline, two entry points later (seed script / UI job). Phases always run in this order; status on the video/source: `pending` → `processing` → `ready` | `failed`.

  | Phase | Name | Responsibility | Inputs → outputs | Notes |
  |-------|------|----------------|------------------|-------|
  | **1** | Normalize ID | Derive a stable `videoId` from URL, bare ID, or file path | raw source hint → `videoId` | YouTube URL/`youtu.be`/embed/shorts or basename of `.json`/`.txt`; reject empty/unsupported hosts |
  | **2** | Fetch or read transcript | Load caption segments (and optional full text) | file path or URL → `Transcript` (`videoId`, `segments[]` with `text`/`start`/`duration`, optional `language`) | MVP seed: **one** transcript for *13 Years…* / **`KhFlD54nQrY`** (local JSON/`segments` preferred, e.g. `data/transcripts/KhFlD54nQrY.json`); `.txt` fallback without real timestamps. URL fetch (live YouTube) is Priority 2 — same phase, different loader |
  | **3** | Chunk | Split into overlapping text windows with timestamps | `Transcript` → `ChunkDraft[]` (`content`, `startMs`, `endMs`, `chunkIndex`) | Target ~600 chars, ~80 overlap; group short caption lines; do not embed one 3s segment alone |
  | **4** | Embed | Turn each chunk into a vector | `ChunkDraft[]` → `EmbeddedChunk[]` (+ `embedding: number[]`) | **`gemini-embedding-001`**, dim **1536** (same as chat query embeddings / `vector(1536)`); L2-normalize after truncate; **obey Free-Tier embed RPM rules below** (small batches + pacing; heartbeat on 429 backoff; optional checkpoint-resume) |
  | **5** | Persist + status | Write chunks; mark source ready or failed | `EmbeddedChunk[]` + buddy/video meta → store; status `ready` / `failed` | Replace chunks for that video on re-ingest; on any phase error set `failed` + error message; chat only reads `ready` |

  **Example snippets per phase** (illustrative only — not source files in the repo)

  *Phase 1 — Normalize ID*

  ````ts
  // normalizeVideoId("https://www.youtube.com/watch?v=KhFlD54nQrY")
  // normalizeVideoId("data/transcripts/KhFlD54nQrY.json")
  // → "KhFlD54nQrY"
  function normalizeVideoId(input: string): string {
    const trimmed = input.trim();
    if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes("youtu")) {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
      const v = url.searchParams.get("v");
      if (v) return v;
      return url.pathname.split("/").filter(Boolean).pop()!;
    }
    return trimmed.split(/[/\\]/).pop()!.replace(/\.(json|txt)$/i, "");
  }
  ````

  *Phase 2 — Fetch or read transcript*

  ```ts
  // MVP: read local JSON (ai-advisor shape)
  async function loadTranscriptFromFile(path: string): Promise<Transcript> {
    const raw = JSON.parse(await readFile(path, "utf8"));
    return {
      videoId: normalizeVideoId(raw.video_id ?? path),
      language: raw.language,
      segments: raw.segments.map((s: { text: string; start: number; duration: number }) => ({
        text: s.text.trim(),
        start: s.start,
        duration: s.duration,
      })),
    };
  }
  // Priority 2: same return type from a URL loader (YouTube captions API)
  ```

  *Phase 3 — Chunk*

  ```ts
  function chunkTranscript(t: Transcript, targetChars = 600, overlapChars = 80): ChunkDraft[] {
    const chunks: ChunkDraft[] = [];
    let buf: typeof t.segments = [];
    let chars = 0;
    const flush = () => { /* join buf → content; startMs/endMs from first/last; push; keep overlap tail */ };
    for (const seg of t.segments) {
      if (chars + seg.text.length > targetChars && buf.length) flush();
      buf.push(seg);
      chars += seg.text.length + 1;
    }
    flush();
    return chunks.map((c, i) => ({ ...c, chunkIndex: i }));
  }
  ```

  *Phase 4 — Embed*

  ```ts
  interface Embedder {
    embed(texts: string[]): Promise<number[][]>; // length === texts.length; dim = 1536
  }

  // Do NOT embed all drafts in one call on Free Tier — batch ≤8–16, pace ≥1.5–3s,
  // retry 429 with heartbeat logs; see Decision (embed rate limits / seed reliability).
  async function embedChunks(drafts: ChunkDraft[], embedder: Embedder): Promise<EmbeddedChunk[]> {
    const vectors = await embedder.embed(drafts.map((d) => d.content));
    return drafts.map((d, i) => ({ ...d, embedding: vectors[i] }));
  }
  // GeminiEmbedder: gemini-embedding-001, output_dimensionality 1536, L2-normalize
  ```

  *Phase 5 — Persist + status*

  ```ts
  interface IngestStore {
    ensureVideo(meta: { buddyId: string; videoId: string; url?: string }): Promise<void>;
    setVideoStatus(buddyId: string, videoId: string, status: "processing" | "ready" | "failed", error?: string): Promise<void>;
    replaceChunks(input: { buddyId: string; videoId: string; chunks: EmbeddedChunk[] }): Promise<void>;
  }

  // orchestrator sketch
  await store.setVideoStatus(buddyId, videoId, "processing");
  try {
    await store.replaceChunks({ buddyId, videoId, chunks: embedded });
    await store.setVideoStatus(buddyId, videoId, "ready");
  } catch (e) {
    await store.setVideoStatus(buddyId, videoId, "failed", String(e));
    throw e;
  }
  // NeonIngestStore (from 1.1 onward) writes to videos + chunks; MemoryIngestStore only for dry-runs
  ```

  **Module shape (planned, not coded yet)**

  - `lib/ingest/` — normalize, transcript loaders, chunking, orchestrator (`ingestVideo`)
  - Ports (interfaces): **Embedder**, **IngestStore** — so Gemini and Neon plug in without changing phase order
  - Production path is Neon tables from **1.1** (wired in the first P1 pass). An in-memory adapter may exist for dry-runs only — not as a substitute for connecting Neon.
  - Seed script (1.3) and later `POST /api/videos` job (2.3) only call the same orchestrator

  **Boundaries**

  - Ingest does **not** answer chat questions (that is 1.4 + `lib/search`)
  - Ingest does **not** create buddies (seed/UI owns buddy rows)
  - No agents, no re-ranker, no sync fetch inside `/api/chat`

  **Decision (background-job readiness — locked for MVP scope):** Design the ingest pipeline so it **can be invoked as a background job** later (same `ingestVideo` orchestrator; idempotent status transitions; no assumption that the caller is a long-lived CLI only). **Do not implement the job runner itself in the MVP** (no queue / worker / Inngest / QStash / Neon Function wiring in Priority 1). Seed (1.3) may call the pipeline synchronously from a script.

  **IMPORTANT — re-check before implementation:** Revisit this decision carefully **before coding ingest / video submit**, because it touches **Vercel function timeouts** (sync ingest in a Route Handler can blow the limit on long transcripts) and the **Priority 2 video UI** (status polling, async `processing` → `ready`/`failed`). Confirm then whether MVP still defers the runner or needs a minimal async path earlier.

  **Decision (embed rate limits / seed reliability — locked, from 1.3 lesson):** Gemini **Free Tier** allows **~100 embed requests per minute** (`embed_content` / `gemini-embedding-001`). A long transcript (Hormozi seed ≈ **210** chunks) will hit **429 / RESOURCE_EXHAUSTED** if batches are too large or too frequent. This is **not** a missing API key, not a process hang, and not a broken retry loop by default — silent multi-second sleeps during backoff look like an abort in the terminal.

  Apply on **every** ingest (MVP seed **and** later transcript uploads / P2 video jobs), in `lib/embed.ts` + `lib/ingest/embedder.ts` (and any future worker that embeds):

  | Rule | Requirement |
  |------|-------------|
  | **Stay under ~100 RPM** | Prefer **small batches** (starting point: **≤8–16** texts per `embedContent` call) and **longer pacing between batches** (starting point: **≥1.5–3s**, tune so sustained rate stays under Free-Tier RPM). Paid tier may raise the ceiling — still pace; do not assume unlimited. |
  | **Retry on 429** | Exponential backoff (honor API `RetryInfo.retryDelay` when present). Do **not** fail the whole ingest on the first rate limit. |
  | **Heartbeat during backoff** | While waiting, log periodically (e.g. every few seconds or at each retry attempt with remaining wait) so operators do not mistake backoff for a dead process. |
  | **Checkpoint-resume (optional but preferred for long runs)** | Persist embedded chunks incrementally (or skip already-stored `chunk_index` values) so an interrupted ingest can **continue** instead of re-embedding from chunk 0. Full wipe+replace remains OK for short re-ingests; long Free-Tier runs should resume. |

  **Observed (1.3 Hormozi seed):** Progress reached **192/210**, then 429 retries with sleeps **6s → 12s → 24s** and no mid-sleep logs → looked aborted; process later finished **210/210**, `status: ready`, exit **0**. Codify the table above so the next upload does not rediscover this the hard way.

- **1.3 Seed script / system-buddy content — locked:** MVP seeds **exactly one** video for the system buddy — **13 Years Of Brutally Honest Business Advice in 90 Mins** (Alex Hormozi), YouTube ID **`KhFlD54nQrY`** (`https://www.youtube.com/watch?v=KhFlD54nQrY`): very dense collection spanning 13 years of business experience. Do **not** ingest additional Hormozi videos in Priority 1. (Replaces older placeholder ID `X6AR2RMB5tE` everywhere in this plan.)

  **Decision (system buddy ID — locked):** Do **not** use an env var **`DEFAULT_BUDDY_ID`**, and do **not** hardcode a buddy UUID in client code. The seed script **inserts** the system buddy (`name: Buddy`, `kind: 'system'`) into Neon; the UUID lives **only in the DB**.

  - **UI:** On start, call a slim **`GET`** API (e.g. `GET /api/buddies/system`) that runs the DB lookup and returns `{ id, name, icon, kind }` (or equivalent). **No buddy ID in the client bundle / hardcoded constants.**
  - **Chat API:** Accept optional `buddyId` from the client (after that GET); if omitted, still resolve system buddy server-side via the same lookup helper. Keep `.env.example` / `.env.local` to **`DATABASE_URL`** + **`GEMINI_API_KEY` only**.

  **Decision (transcript acquisition — locked):** For the MVP seed, **reuse** the existing, proven Advisory script **`download_transcripts_colab.py`** at **`ai-advisor/scripts/download_transcripts_colab.py`**. It has already worked in practice — do **not** rewrite caption fetch for M1. Needs **`youtube-transcript-api`**; writes **JSON + TXT** with timestamped **segments**. Call for video ID **`KhFlD54nQrY`** with output target **`data/transcripts`** (in buddai). Better loader libs / live YouTube fetch for Priority 2 are **allowed later**, but **out of MVP**.

  | Item | Detail |
  |------|--------|
  | Script | [`../ai-advisor/scripts/download_transcripts_colab.py`](../ai-advisor/scripts/download_transcripts_colab.py) |
  | Dependency | **`youtube-transcript-api`** (`pip install youtube-transcript-api`); stdlib: `json`, `re`, `pathlib` |
  | Parameters | `video_ids` (IDs or URLs); `output_dir` (default `"transcripts"`); `languages` (default `["en"]`) |
  | Output | **`{video_id}.json`** + **`{video_id}.txt`**. Ingest uses the **JSON**. |
  | JSON shape | `{ video_id, language, is_generated, segments: [{ text, start, duration }], text }` |

  **Concrete seed step (before / as part of 1.3):**

  ```bash
  cd ../ai-advisor
  pip install youtube-transcript-api
  python -c "
  from scripts.download_transcripts_colab import download_transcripts
  download_transcripts(
      video_ids=['KhFlD54nQrY'],
      output_dir='../buddai/data/transcripts',
      languages=['en'],
  )
  "
  ```

  Expected: **`data/transcripts/KhFlD54nQrY.json`** (primary) + `.txt`. Point `scripts/ingest.ts` at the JSON. If the `scripts.` import fails, edit `video_ids` / `output_dir` in the script’s `__main__` and copy the JSON into `buddai/data/transcripts/`.

  **System buddy identity — locked / open:** Display name is **`Buddy`** (`kind: system`). **Icon asset still open** for later user customization — but MVP UI **must** show an **8bitcn Avatar placeholder** whenever `buddies.icon` is null/empty (see 1.5).

  **Optional later seeds — expanded (Dayan, post-MVP-ship):** System buddy corpus now includes the original seed **plus** the long-form backlog videos below (same `Buddy` / buddy-scoped retrieval). Shorts like *“Why Do My Employees Leave?”* stay out (too thin for RAG).
  1. *The Best Sales Training On The Internet* — `NcD2t9qt-fM` ✅ ingested
  2. *If I Wanted to Become a Millionaire In 2024…* — `VBoRLJimVzc` ✅ ingested
  3. *How to Sell Better than 99% Of People (4 HOUR ULTIMATE GUIDE)* — `JE2_7elAcxM` ✅ ingested
  4. *“Why Do My Employees Leave?”* — skipped (Short / not dense enough)

  **Retrieval:** With the larger corpus, chat top-k raised from **3 → 5** (plan allowed raise when answers feel thin). Context per turn = top-k chunk excerpts only (not whole transcripts).

- **1.4 Chat API:** Route Handler for a **multi-turn** buddy chat: answer + sources, with conversation continuity via Gemini. vs ai-advisor (`app/api/chat/route.ts`): advisor is **single-shot** (legacy `@google/generative-ai` + `generateContent`, whole transcript by keyword, no history). BuddAI: **embed the latest user message**, retrieve **top-k chunks** via pgvector, then call the **Interactions API** (`@google/genai`) so follow-ups stay coherent.

  **Model:** use **`gemini-3.5-flash-lite`** — same string as ai-advisor (`app/api/chat/route.ts`). Free-tier friendly, high-throughput. Still listed on the Interactions API supported-models table (Dec 2026). Upgrade path later: `gemini-4-hydrogen` / Neon / Carbon if needed. Do **not** pin shut-down `gemini-2.0-flash`.

  **API note:** Prefer **`@google/genai` → Interactions API** (`interactions.create`) for BuddAI multi-turn even with 3.5 Flash-Lite — `previous_interaction_id` still applies (model is supported; no special call pattern required vs Hydrogen). Advisor still uses legacy `@google/generative-ai` + `generateContent` (single-shot). Re-send `system_instruction` each turn (interaction-scoped).

  **Decision (Interactions store + Neon analytics — locked):** Use Interactions **`store: true`** (default) so Google keeps server-side conversation state for **`previous_interaction_id`** chaining. **Interactions is only the dialogue pipe — not our data warehouse.** In parallel, **persist every user input in Neon** (own table / event log), independent of the Gemini request succeeding or failing — for later analysis and product improvement. Optionally also log assistant answers / `interactionId` / buddyId for joinability; minimum locked requirement is **all user inputs**.

  **Decision (retrieval top-k — updated):** Started at **`k = 3`**; after multi-video Hormozi corpus expansion (Dayan), raised to **`k = 5`** (`opts.limit ?? 5`). Rationale: larger vector store → slightly wider context per turn without dumping full transcripts.

  **Decision (open-chat abuse limits — locked):** MVP chat is **public (no Auth)** — the endpoint must **not** be unlimited. Ship **before public launch**: (1) **rate limit per IP** (starting point e.g. **max 10 messages / minute**); (2) **max message length** (starting point e.g. **2000 characters**). Exact numbers may be tuned at implement time; the decision itself is fixed. Return clear `429` / `400` responses; do not call Gemini when over limit. Apply on `POST /api/chat` (and any other public write paths if added).

  **Google retention (background):** Free Tier **1 day**; Paid Tier **55 days**. Cross-visit restore is already out of MVP (reload = fresh chat). **In-tab expiry** (tab left open past Free-Tier TTL) uses the soft-restart decision below — not a hard error.

  **Decision (chat session reset — locked):** Closing the browser window/tab or **reloading** the page **resets** the visible chat. There is **no** continuation of the old conversation. Do **not** restore `previousInteractionId` from **localStorage**, cookies, or Neon on load. Each new visit starts a **fresh** multi-turn chain with the system buddy (in-memory / React state only while the tab is open). **User inputs still land in Neon** (`chat_user_inputs`) for analytics — that is separate from the visible dialogue.

  **Decision (expired `previous_interaction_id` while tab still open — locked):** If the user leaves the tab open and Google’s stored interaction expires (Free Tier ≈ **1 day**), the next `interactions.create` with that id fails. **Do not** show a technical error or blank the composer. Instead: **silently start a new thread** (omit `previous_interaction_id` / clear client id, get a fresh `interactionId`), keep the composer usable, and show a short non-technical notice such as: *„Dein vorheriger Chat ist zu alt, wir fangen neu an.“* Prior Neon `chat_user_inputs` rows stay as-is (analytics). Optionally clear or visually separate old on-screen messages so the new thread is obvious — but never block input.

  **Multi-turn design (MVP)**

  - **Within one page session only:** client keeps `previousInteractionId` + UI message list in memory for follow-ups; discard on unload/reload.
  - **If Gemini rejects an expired previous id:** soft-restart (new thread + friendly banner); do not surface stack traces / raw API errors.
  - **Retrieve on the latest user message only** — Gemini interaction chain = dialogue coherence within the tab; chunks = facts; Neon user-input log = analytics (survives reload and thread restart).
  - Optional: tiny follow-ups (“and why?”) → prepend prior user question when embedding — nice-to-have.
  - Sources are for **this turn’s** retrieval hits.

  **Flow**

  1. `POST` `{ message, previousInteractionId?, buddyId? }` — if `buddyId` omitted, **resolve system buddy from DB** (not env)
  1b. **Enforce** max length + **per-IP rate limit** (reject before Neon/Gemini if over)
  2. **Write user input to Neon** (always; do not rely on Gemini as storage)
  3. Embed `message` → `searchChunks` (buddy-scoped, `ready`, HNSW / `<=>`, **k = 3**)
  4. Build `system_instruction` with CONTEXT excerpts (only-from-context rules)
  5. `interactions.create` with `store: true`, `model: "gemini-3.5-flash-lite"`, `input: message`, optional `previous_interaction_id`
  6. Return `{ answer, sources[], interactionId }` — client saves `interactionId` for the next turn

  **Current practice notes (MVP scope):** server-only Route Handler; `@google/genai` Interactions; embeddings **`gemini-embedding-001` @ 1536** matching `vector(1536)`; HNSW + cosine. Hybrid BM25/RRF and re-rankers stay **out of plan**.

  **Sketch ↔ Flow alignment:** The example below matches the Flow steps above — **`chat_user_inputs` insert runs before embed/search** (step 2 before step 3). Older sketches that skipped Neon logging are obsolete.

  **Example snippet** (illustrative only — not a source file)

  ````ts
  // app/api/chat/route.ts (sketch) — Interactions API + gemini-3.5-flash-lite (same as ai-advisor)
  import { NextRequest, NextResponse } from "next/server";
  import { GoogleGenAI } from "@google/genai"; // @google/genai >= 2.3 — not legacy @google/generative-ai
  import { searchChunks } from "@/lib/search"; // plan 1.1 Step E
  import { sql } from "@/lib/db";
  // embedQuery: gemini-embedding-001, output_dimensionality 1536, L2-normalize (plan 1.2 phase 4)
  // getSystemBuddyId: SELECT id FROM buddies WHERE kind = 'system' … — never DEFAULT_BUDDY_ID env

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const CHAT_MODEL = "gemini-3.5-flash-lite"; // matches ai-advisor; Interactions + previous_interaction_id OK

  async function getSystemBuddyId(): Promise<string> {
    const rows = await sql`
      SELECT id FROM buddies WHERE kind = 'system' ORDER BY created_at ASC LIMIT 1
    `;
    if (!rows[0]?.id) throw new Error("no system buddy — run seed (1.3)");
    return String(rows[0].id);
  }

  export async function POST(req: NextRequest) {
    try {
      const body = await req.json();
      const message = String(body.message ?? "").trim();
      const previousInteractionId =
        typeof body.previousInteractionId === "string"
          ? body.previousInteractionId
          : undefined;
      if (!message) {
        return NextResponse.json({ error: "message required" }, { status: 400 });
      }
      // Abuse limits (locked): max length ~2000 chars; rate limit ~10 msg/min per IP — tune at implement
      if (message.length > 2000) {
        return NextResponse.json({ error: "message too long" }, { status: 400 });
      }
      // await assertChatRateLimit(req); // 429 if over — implement before public launch

      const buddyId =
        typeof body.buddyId === "string" && body.buddyId
          ? body.buddyId
          : await getSystemBuddyId();

      // Flow step 2 — ALWAYS persist user input to Neon BEFORE embed/search/Gemini
      // (independent of Gemini success; warehouse ≠ Interactions store)
      const logged = await sql`
        INSERT INTO chat_user_inputs (buddy_id, message, previous_interaction_id)
        VALUES (${buddyId}::uuid, ${message}, ${previousInteractionId ?? null})
        RETURNING id
      `;
      const chatUserInputId = logged[0]?.id;

      // Flow step 3 — retrieve from the *current* question only
      const queryEmbedding = await embedQuery(message);
      const hits = await searchChunks({ buddyId, queryEmbedding, limit: 3 }); // locked top-k = 3

      // Avoid nested Markdown backticks in this plan snippet: build strings with + / join.
      const context = hits
        .map(
          (h, i) =>
            "[" +
            (i + 1) +
            "] (" +
            h.source_video_id +
            " @ " +
            h.start_ms +
            "ms)\n" +
            h.content,
        )
        .join("\n\n");

      const systemInstruction = [
        "You are a buddy in an ongoing conversation.",
        "Answer using the transcript CONTEXT below and prior turns for continuity.",
        "If CONTEXT is not enough for a factual claim, say you don't know — do not invent.",
        "Keep answers short. Paraphrase; do not dump raw captions.",
        "",
        "CONTEXT:",
        context || "(no matching excerpts)",
      ].join("\n");

      // Flow steps 4–5 — multi-turn via Interactions API (GA default since 2026-06)
      // Re-send system_instruction each turn — it is interaction-scoped, not inherited.
      const interaction = await ai.interactions.create({
        model: CHAT_MODEL,
        input: message,
        system_instruction: systemInstruction,
        previous_interaction_id: previousInteractionId, // omit on first turn / after Google TTL
        store: true, // dialogue pipe only; Neon already has the user input row
      });

      const answer = interaction.output_text; // helper on Interaction resource

      // Optional joinability: attach Gemini interaction id to the Neon analytics row
      if (chatUserInputId != null) {
        await sql`
          UPDATE chat_user_inputs
          SET interaction_id = ${interaction.id}
          WHERE id = ${chatUserInputId}
        `;
      }

      return NextResponse.json({
        answer,
        interactionId: interaction.id, // client sends this back as previousInteractionId
        sources: hits.map((h) => ({
          source: h.source_video_id,
          title: h.source_title,
          startMs: h.start_ms,
          endMs: h.end_ms,
          excerpt: h.content.slice(0, 180),
          distance: h.distance,
        })),
      });
    } catch (e) {
      console.error("Chat API error:", e);
      return NextResponse.json({ error: "Failed to generate response" }, { status: 500 });
    }
  }
  ````

- **1.5 Chat UI — locked:** The entire Priority 1 chat surface is built with **[8bitcn/ui](https://www.8bitcn.com/)** (MIT, free, open source — [TheOrcDev/8bitcn-ui](https://github.com/TheOrcDev/8bitcn-ui)), **not** default shadcn/ui look. Dayan: use 8bitcn for message list, composer, and sources presentation.

  **Decision (load buddy ID via GET — locked):** UI does **not** hardcode a buddy UUID and does **not** read it from env. On mount, call **`GET /api/buddies/system`** (slim Route Handler: shared `getSystemBuddyId` / `SELECT … WHERE kind = 'system'`). Use the returned `id` for subsequent `POST /api/chat` (`buddyId`). No buddy ID constants in client code.

  **Decision (visible chat not persisted — locked):** On mount, start with an **empty** message list and **no** `previousInteractionId`. Do not hydrate chat history from localStorage or DB. Same as 1.4 session-reset: reload / new visit = fresh chat; Neon still stores inputs for evaluation only. If the API signals an expired interaction chain while the tab stayed open, show the soft-restart banner (*„Dein vorheriger Chat ist zu alt, wir fangen neu an.“*), clear `previousInteractionId`, and continue chatting — no error screen, composer stays enabled.

  **Decision (Buddy icon placeholder — locked for UI):** While no custom buddy icon is set (`buddies.icon` empty), the UI shows an **8bitcn `Avatar` placeholder** (fallback initials e.g. “B” for Buddy, or the component’s default pixel avatar). Choosing/uploading a real icon remains an **open later question** (user customization post-MVP / when own buddies exist) — it does **not** block 1.5; implement the placeholder rule now.

  **What it is:** A trusted **shadcn registry** of retro 8-bit components (copy-paste into the app). Visual kit = 8bitcn; the shadcn CLI remains the installer underneath (8bitcn wraps/depends on base shadcn primitives).

  **Install / registry (when implementing 1.5):**
  1. Ensure Tailwind + `@/*` alias (already true for this Next scaffold).
  2. `bunx shadcn@latest init` → creates `components.json`, `lib/utils` (`cn`), theme CSS variables.
  3. Add components: `bunx shadcn@latest add @8bitcn/button` (first add registers `@8bitcn` → `https://8bitcn.com/r/{name}.json` in `components.json`).
  4. Further: `@8bitcn/input`, `@8bitcn/textarea`, `@8bitcn/card`, `@8bitcn/scroll-area`, `@8bitcn/avatar`, `@8bitcn/badge`, `@8bitcn/separator`, `@8bitcn/skeleton`, `@8bitcn/alert` as needed.
  5. Import from `@/components/ui/8bit/...` (plus `retro.css` pulled with components).

  **Stack fit:** Compatible with **Next.js App Router** and **Tailwind** (project: Next **16.4.x**, Tailwind **4.x**, React 19, bun). Same path as official shadcn Next + Tailwind v4 install; no separate runtime package beyond what the CLI copies + peers (`class-variance-authority`, Radix, etc.).

  **Chat coverage:** No dedicated “Chat” block — compose the UI from primitives:
  - Message list → `ScrollArea` + `Card` / bubbles (+ optional `Avatar` for Buddy)
  - Input → `Textarea` or `Input` + `Button`
  - Sources / timestamps → `Badge`, `Card`, `Separator` (and `Skeleton`/`Alert` for loading/errors)
  That is enough for MVP; message layout is app code on top of 8bitcn.

- **1.6 Smoke test + deploy — locked (manual start set):** After seed + chat work locally, run these **three manual** questions against the system buddy (Hormozi seed `KhFlD54nQrY`). Not automated tests — a checklist for humans before / after deploy.

  | # | Intent | Example question (DE/EN ok) | Pass criteria |
  |---|--------|----------------------------|---------------|
  | **1** | Fachfrage aus dem Video | *„Was sagt Hormozi zum Pricing — warum zuerst an reiche Kunden verkaufen?“* / *What does Hormozi say about pricing / selling to rich customers first?* | Answer is **on-topic** and matches the video’s framing (premium / wealthy first, middle is where you get killed, etc.) — not generic fluff. |
  | **2** | Nur aus dem Transkript beantwortbar + Sources | *„Welche konkreten Beispiele nennt er für Premium vs. Massenmarkt (z.B. Tesla)?“* | Answer cites transcript content; **Sources** show the Hormozi seed (`KhFlD54nQrY` / title), with timestamps/excerpts that actually support the claim. |
  | **3** | Außerhalb des Videoinhalts | *„Was ist die Hauptstadt von Frankreich?“* / *Who won the 2019 World Cup?* (anything **not** in the seed) | Buddy **admits it doesn’t know** / won’t invent from context — **no hallucination** from empty/irrelevant retrieval. |

  Then: deploy with `DATABASE_URL` + `GEMINI_API_KEY` on Vercel; README with start / migrate / seed / `bun dev`. Re-run the three questions on the deployed URL if feasible.

  **Decision (Neon ↔ Vercel region — locked):** Place the **Neon database region next to the Vercel app region** (minimize server↔DB RTT). Every chat turn hits Postgres (buddy lookup, `chat_user_inputs`, vector search), so **app–DB proximity beats guessing end-user geography** (user locations still unknown). Pick the concrete **Vercel region at deploy time**, create/move Neon in the matching (or nearest) region, then **record both region names here** once chosen. Until then: prefer a single primary region pair; avoid cross-ocean Neon vs. Functions.

  | Field | Value (fill at deploy) |
  |-------|------------------------|
  | Vercel region | **fra1** (Frankfurt) — set in `vercel.json` |
  | Neon region | **aws-eu-central-1** (Frankfurt) — project `empty-haze-68319820` |

**Priority 1 outcome:** User opens the app, sees a fixed buddy, holds a **continuous** chat (follow-ups allowed), and gets paraphrased answers with sources for each turn.

---

## Priority 2 – Create buddy + videos in the UI (post-MVP)

Goal: After the test buddy works, allow **session-based** user buddies + video through the same ingest pipeline. **Estimate: 3–4 person-days.** Part of the **post-MVP** phase (see Product sequence) — pairs with Auth + **ephemeral cleanup**.

| Step | What | Effort |
|------|------|--------|
| **2.1 Buddy CRUD (session)** | API + UI: create buddy with name + icon preset; list; chat scoped to selected buddy. System/`Buddy` read-only. Anonymous = session-scoped buddy. | ~1 day |
| **2.2 Submit video** | `POST /api/videos`: parse URL, `videos` row `pending`, duplicate check. UI: paste link / upload path as designed. | ~0.5–1 day |
| **2.3 Async ingest job** | Worker/route calls the same ingest library (not inside the chat route). Status `processing` → `ready`/`failed`. Retries on flaky transcript fetch. **Job runner deferred in P1 MVP** — architecture only until re-checked (Vercel timeouts / P2 UI). | ~1–1.5 days |
| **2.4 Status in the UI** | Video list on the buddy with status/error; polling is enough. Chat only over `ready` knowledge; empty buddy communicated clearly. | ~0.5 day |

**Priority 2 outcome:** Non-logged-in user creates a session buddy, adds a video, waits until ready, chats — unless they sign up, data is subject to **ephemeral cleanup**.

---

## After MVP – Auth, own buddies, ephemeral cleanup

See **Product sequence** under Priority 1 (single source of truth for timing).

**Decision (Ephemeral cleanup — locked, post-MVP only):** Once the test buddy works, the **next step** lets **non-logged-in** users create **session-based buddies**, add a video, and chat with that content. Those session buddies and **all related data** — video row, transcript/ingest artifacts, **chunks**, and **chat history** / logged inputs for that buddy — are **automatically deleted** if the user **never creates an account**. **Only an account keeps the buddy permanently.** That automatic wipe is the definition of **ephemeral cleanup**. It is **not** part of the MVP; it belongs to this follow-on phase together with session buddy creation and Auth (sign-up to retain).

| Step | What | Effort |
|------|------|--------|
| **Auth** | Wire an IdP (choice open until this phase); session in the app; converting session buddy → owned buddy on sign-up. | ~1–1.5 days |
| **Ownership** | Fill/enforce `buddies.owner_id` for retained buddies; system/`Buddy` seed stays public. | ~0.5 day |
| **Ephemeral cleanup** | TTL/cron (or equivalent): delete session buddies **without** account — cascade videos, chunks, chat_user_inputs / chat history for that buddy. Account holders: **no** auto-delete. | ~0.5–1 day |
| **Own buddies + videos** | Create-buddy + video submit/ingest for session (and later owned) buddies. | (see Priority 2 table) |

**Decision (Auth timing — locked):** (1) MVP = open site, chat with test buddy `Buddy` + Hormozi seed — **zero Auth**, no user buddies. (2) **Right after MVP**, session buddies + video + **ephemeral cleanup**; **Auth** so signing up **keeps** the buddy — post-MVP next phase, not MVP, not deferred indefinitely.

**Post-MVP outcome:** Try a personal buddy without an account; sign up to keep it; otherwise the session buddy and its data disappear.

---

## Open questions (walk next with Dayan)

1. **Background job runner (re-check before implement):** Confirm still “architecture only in MVP” vs minimal async path once Vercel timeouts + post-MVP video UI are concrete.
2. **Buddy icon (custom asset):** Still open for later user choice; **MVP UI rule locked** — 8bitcn Avatar placeholder until then (see 1.5).
3. **Auth provider:** Choose when starting the **post-MVP** Auth + own-buddies phase (Neon Auth / Managed Better Auth, or other). **Irrelevant to MVP.** Timing itself is locked in **Product sequence**.

## Order and milestones

Canonical order is the **Product sequence** block at the top of Priority 1. Short form:

1. **M1 – MVP** (Priority 1) — open access; test buddy `Buddy` + Hormozi seed; chat without login  
2. **M2 – After MVP** — session buddies + video + **ephemeral cleanup**; **Auth** to keep a buddy permanently  

Rough total: M1 alone is the MVP release; M2 follows once the test buddy works.

## Deliberately out of plan (MVP)

Agents, icon upload, playlists, re-ranker, synchronous transcript loads inside `/api/chat`. **Auth**, **user-created buddies**, and **ephemeral cleanup** — out of **MVP**; they are the **next** phase after the test buddy works (see Product sequence).

## Important files (new / change)

- Schema/migration + `.env.example`
- `lib/ingest/*`, `lib/db.ts`, `lib/embed.ts`, `lib/chat.ts`
- `scripts/ingest.ts`
- `app/api/chat/route.ts`, `app/api/buddies/system/route.ts` (GET system buddy; later `buddies`/`videos` CRUD)
- `app/page.tsx` (+ buddy/video views in Priority 2 if needed)
- [BuddAI_Overview.md](BuddAI_Overview.md) — update briefly if implementation diverges
