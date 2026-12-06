# BuddAI – Implementation Plan

## Project overview (read first — for a new session)

**What it is:** **BuddAI** is an AI **buddy** platform. Users chat with a buddy whose knowledge comes from **video transcripts** (chunk → embed → retrieve → answer with sources/timestamps). Grounded via **RAG over Neon pgvector**, paraphrased answers — not keyword match over whole transcript files.

**Where we are:** **Priority 1 (MVP) is shipped** — schema, ingest, multi-video seed, chat SSE, shadcn UI, rate limits, eval scripts, Vercel deploy. This file keeps locked decisions and history; **current behavior lives in code** + [BuddAI_Overview.md](BuddAI_Overview.md) / [README.md](README.md). Next scope is **post-MVP** (session buddies, video UI, ephemeral cleanup, Auth). Custom Buddy icon asset still open later; **shadcn Avatar placeholder** remains the MVP UI rule.

**Product sequence (short):** (1) **MVP (done)** — open site, no login, system buddy **`Buddy`** over a Hormozi transcript corpus. (2) **After MVP** — session buddies + video + **ephemeral cleanup**; **Auth** only to **keep** a buddy permanently.

**Core decisions (locked / implemented):**

| Topic | Decision |
|--------|----------|
| DB | **Neon Postgres + pgvector** (`db/schema.sql`, migrate, `lib/db.ts`, `lib/search.ts`) |
| Embeddings | **`gemini-embedding-001`**, **`vector(1536)`**, HNSW + cosine (`<=>`); L2-normalize after truncate |
| Chat model | **`gemini-3.5-flash-lite`** (fallback **`gemini-3.1-flash-lite`**) via **Interactions API** (`@google/genai`), **`store: true`**, streaming + `previous_interaction_id` |
| Chat transport | **`POST /api/chat` returns SSE** (`sources` → `delta`* → `done` / `error`) — not a single JSON answer blob |
| Analytics | **Every user input** also stored in Neon (`chat_user_inputs`); Interactions ≠ warehouse |
| Retrieval | Candidate pool **12** → expand/diversify → **final CONTEXT ≤ 6**; continuing follow-ups may **reuse** prior chunk IDs |
| UI | **[shadcn/ui](https://ui.shadcn.com/)** (base-nova) + `components/chat-panel.tsx` |
| Seed buddy | Name **`Buddy`** (`kind: system`); corpus = **`SEED_VIDEOS` in `scripts/ingest.ts`** (14 Hormozi long-form videos; primary seed `KhFlD54nQrY`) |
| Auth | **None in MVP** — open access, immediate chat |
| Post-MVP | Session buddies + video; auto-delete if no account (**ephemeral cleanup**); Auth to retain |

**Stack snapshot:** Next.js **16** App Router, React 19, Tailwind **4**, bun; Gemini for embed + chat; Neon for vectors + analytics. Deploy: Vercel **`fra1`**, Neon **`aws-eu-central-1`**.

**What to do next:** Post-MVP work (Priority 2 + Auth/ephemeral) — not re-implement P1. Prefer locked **Decision** bullets and **code** over older “scaffold / implement next” wording if anything conflicts.

---

Based on [BuddAI_Overview.md](BuddAI_Overview.md). **Current state:** full MVP in repo (`lib/`, `app/api/`, `scripts/`, `db/schema.sql`). System buddy corpus: Hormozi videos listed under **1.3** / `SEED_VIDEOS`.

**Defaults (locked in):** Gemini for embeddings + answers; Neon Postgres + pgvector; one shared ingest library for the script and later UI jobs. Embeddings: **`gemini-embedding-001`**, **`vector(1536)`** (not full 3072), HNSW + cosine (`vector_cosine_ops`). Chat UI: **[shadcn/ui](https://ui.shadcn.com/)** (base-nova).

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
    UI["Next.js App Router pages<br/>app/page.tsx + shadcn components<br/>Chat UI only — no secrets, no buddy UUID hardcoded"]
  end

  subgraph edge ["Backend — same Next.js app server-side"]
    GET["GET /api/buddies/system"]
    POST["POST /api/chat · SSE"]
    LIB["lib/: db, search, embed, chat, ingest<br/>scripts/: migrate, ingest, download, eval"]
  end

  subgraph data ["Database"]
    NEON["Neon Postgres + pgvector<br/>buddies · videos · chunks vector 1536<br/>chat_user_inputs · HNSW cosine"]
  end

  subgraph external ["External APIs"]
    GEM_E["Gemini Embeddings<br/>gemini-embedding-001 @ 1536"]
    GEM_C["Gemini Interactions<br/>gemini-3.5-flash-lite · store true · stream"]
  end

  UI -->|"HTTP JSON"| GET
  UI -->|"SSE · message · previousInteractionId · buddyId · priorChunkIds"| POST
  GET --> LIB
  POST --> LIB
  LIB -->|"SQL"| NEON
  LIB -->|"embed query / chunks"| GEM_E
  LIB -->|"stream + previous_interaction_id"| GEM_C
```

**Read as:** Browser hosts the **shadcn** chat UI. Every chat/buddy call is an **HTTP hop** into **Next.js Route Handlers** (the backend boundary — same deployment, server-only code). Chat answers **stream over SSE**. Persistence is **Neon Postgres with pgvector**; Gemini is called only from the server for embeddings and Interactions chat.

---

## Priority 1 – Working core (shippable MVP) — **DONE**

Goal: One fixed buddy, ask questions, answers with sources/timestamps. **Status: implemented and deployed.**

**Execution rule (Priority 1 / MVP only — historical):** Each implementation step (**1.1**–**1.6**) was intended as its **own single git commit**. Applies **only** to Priority 1 — not to later phases unless restated.

**Execution rule (ingest / embed — all priorities):** Gemini Free Tier ≈ **100 embeds/min**. Every transcript upload must use **small batches + pacing under that RPM**, **heartbeat logs during 429 backoff**, and preferably **checkpoint-resume** so a stopped ingest continues instead of restarting. Full detail: Decision under **1.2** (*embed rate limits / seed reliability*).

**Product sequence (locked — read this first for Auth / ephemeral timing):**

1. **MVP (Priority 1 — shipped)** — **Open access.** System buddy **`Buddy`** over the Hormozi corpus (`SEED_VIDEOS`). Anyone lands on the site and chats **without login**. No Auth, no user-created buddies, no ephemeral cleanup in the MVP.
2. **Next step after the MVP** — Users **without an account** may create **session-based buddies**, upload a video, and chat with that knowledge. **Auth** sits in this same post-MVP phase so a user who **creates an account** can **keep** their buddy permanently. **Ephemeral cleanup** (definition locked below): if they never sign up, session buddy + all related data are **auto-deleted**. Not MVP scope — the follow-on step after M1.

**Design constraint (forward compatibility):** Schema/`buddyId` in Priority 1 must already allow step 2 without a rewrite (`kind`, nullable `owner_id`, buddy-scoped chat, shared ingest, cascade deletes). Do not hard-wire “one buddy forever” into the data model; the MVP *surface* is a single system buddy.

| Step | What | Effort |
|------|------|--------|
| **1.1 Neon + schema** | Project/branch, `pgvector`, tables `buddies`, `videos`, `chunks` (incl. embedding index, status fields). Env: `DATABASE_URL`, `GEMINI_API_KEY`. | ~0.5 day ✅ |
| **1.2 Ingest library** | One pipeline in e.g. `lib/ingest/`: (1) normalize ID → (2) read transcript → (3) chunk + timestamps → (4) embed → (5) DB + status `ready`/`failed`. | ~1–1.5 days ✅ |
| **1.3 Seed script** | `scripts/ingest.ts`: create system buddy, ingest Hormozi **`SEED_VIDEOS`** corpus through the pipeline (see decision below). | ~0.5 day ✅ |
| **1.4 Chat API** | `POST /api/chat` (SSE): multi-turn `{ message, previousInteractionId?, buddyId?, priorUserMessage?, priorChunkIds? }` → retrieve/reuse chunks → Interactions stream → events `sources` / `delta` / `done`. | ~1 day ✅ |
| **1.5 Chat UI** | **shadcn**-based chat (`components/chat-panel.tsx`): load system buddy via **`GET /api/buddies/system`**, SSE streaming, sources/timestamps. No editing; no hardcoded buddy ID. | ~0.5–1 day ✅ |
| **1.6 Smoke test + deploy** | Manual smoke + eval scripts; Vercel `fra1` + Neon `aws-eu-central-1`; README. | ~0.5 day ✅ |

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
  | `lib/search.ts` | **Shipped.** Base vector search plus diversify/expand, lexical recall, distance filters, follow-up reuse — see current file (`SEARCH_CANDIDATE_LIMIT=12`, `FINAL_HIT_LIMIT=6`). Sketch below is the early top-k core only. |

  ````ts
  // lib/search.ts (early sketch — see current file for full retrieval)
  import { sql } from "@/lib/db";

  export async function searchChunks(opts: {
    buddyId: string;
    queryEmbedding: number[];
    limit?: number;
  }) {
    const limit = opts.limit ?? 12; // candidate pool; final CONTEXT capped at FINAL_HIT_LIMIT (6)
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
  // MVP: read local JSON (download-transcripts.py shape)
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

- **1.3 Seed script / system-buddy content — locked / shipped:** System buddy **`Buddy`** is seeded with the Hormozi corpus in **`SEED_VIDEOS`** (`scripts/ingest.ts`). Primary seed remains *13 Years Of Brutally Honest Business Advice in 90 Mins* (`KhFlD54nQrY`). Shorts stay out (too thin for RAG). Source of truth for IDs/titles: **`scripts/ingest.ts`**.

  | # | Title (short) | YouTube ID |
  |---|---------------|------------|
  | 1 | 13 Years Of Brutally Honest Business Advice in 90 Mins | `KhFlD54nQrY` |
  | 2 | The Best SALES TRAINING On The Internet | `NcD2t9qt-fM` |
  | 3 | If I Wanted to Become a Millionaire In 2024… | `VBoRLJimVzc` |
  | 4 | How to Sell Better than 99% Of People (4 HOUR ULTIMATE GUIDE) | `JE2_7elAcxM` |
  | 5 | How to get SO rich you question the meaning of making money | `RdAKXJlMIZM` |
  | 6 | watch this if you're tired of being broke | `YFA8AS5Cu2w` |
  | 7 | Get RICH in the A.I. Revolution (2023) | `KYqEK_T_5M4` |
  | 8 | How To Make More Money Than You Deserve (My 2027 Framework) | `pwZJcLZc3_Y` |
  | 9 | It's Boring, But It Will Make You Rich | `rRI0iH-cpjg` |
  | 10 | The Most Valuable Sales Training You'll Ever Watch | `oVPXgRs0IdI` |
  | 11 | Unfortunately, Business Really Is This Simple | `oUmxbNB6BH0` |
  | 12 | How to become rich with social media | `21flGkcZO3A` |
  | 13 | If I Wanted to Make My First $100K in 2026… | `jfW6gL6hKhk` |
  | 14 | How to Grow Your Business SO Fast in 2026… | `HxEQCHpZzHk` |

  **Decision (system buddy ID — locked):** Do **not** use an env var **`DEFAULT_BUDDY_ID`**, and do **not** hardcode a buddy UUID in client code. The seed script **inserts** the system buddy (`name: Buddy`, `kind: 'system'`) into Neon; the UUID lives **only in the DB**.

  - **UI:** On start, call **`GET /api/buddies/system`** → `{ id, name, icon, kind }`. **No buddy ID in the client bundle.**
  - **Chat API:** Accept optional `buddyId` from the client; if omitted, resolve system buddy server-side. Keep `.env.example` / `.env.local` to **`DATABASE_URL`** + **`GEMINI_API_KEY`** (+ optional `DATABASE_URL_DIRECT`).

  **Decision (transcript acquisition — locked):** Use **`scripts/download-transcripts.py`** (`bun run transcript:download`). Needs **`youtube-transcript-api`**; writes **JSON + TXT** with timestamped **segments** under **`data/transcripts`**.

  | Item | Detail |
  |------|--------|
  | Script | [`scripts/download-transcripts.py`](./scripts/download-transcripts.py) (`bun run transcript:download`) |
  | Dependency | **`youtube-transcript-api`** (`pip install -r requirements.txt`) |
  | Parameters | video IDs or URLs as CLI args; `--output-dir` / `-o`; `--languages` / `-l` |
  | Output | **`{video_id}.json`** + **`{video_id}.txt`**. Ingest uses the **JSON**. |
  | JSON shape | `{ video_id, language, is_generated, segments: [{ text, start, duration }], text }` |

  **Concrete seed step:**

  ```bash
  pip install -r requirements.txt
  bun run transcript:download -- KhFlD54nQrY NcD2t9qt-fM # …or all SEED_VIDEOS IDs
  bun run db:ingest
  ```

  **System buddy identity — locked / open:** Display name is **`Buddy`** (`kind: system`). **Icon asset still open** for later user customization — MVP UI shows a **shadcn Avatar placeholder** whenever `buddies.icon` is null/empty (see 1.5).

  **Retrieval (current):** See **1.4** — not a plain top-k; candidate pool + expand/diversify + final CONTEXT cap, with follow-up chunk reuse.

- **1.4 Chat API — shipped:** Route Handler for a **multi-turn** buddy chat with **SSE** streaming. **Embed / retrieve** (or **reuse prior chunks** on continuing follow-ups), then stream via the **Interactions API** (`@google/genai`) so follow-ups stay coherent.

  **Model:** **`gemini-3.5-flash-lite`**, with fallback **`gemini-3.1-flash-lite`** on upstream pressure. Do **not** pin shut-down `gemini-2.0-flash`.

  **API note:** **`@google/genai` → Interactions API** with **`stream: true`**, `store: true`, `previous_interaction_id`. Re-send `system_instruction` each turn (interaction-scoped).

  **Decision (Interactions store + Neon analytics — locked):** Use Interactions **`store: true`** so Google keeps server-side conversation state for **`previous_interaction_id`** chaining. **Interactions is only the dialogue pipe — not our data warehouse.** Persist **every user input** in Neon (`chat_user_inputs`), independent of Gemini success/failure.

  **Decision (retrieval — current code in `lib/search.ts`):** Not a single top-k. Practical pipeline:

  | Knob | Value |
  |------|-------|
  | Vector candidate pool | `SEARCH_CANDIDATE_LIMIT = 12` |
  | Diversified seeds | `SEARCH_SEED_LIMIT = 4` |
  | Final CONTEXT size | `FINAL_HIT_LIMIT = 6` |
  | Distance filters | absolute max `0.5`; retrieval slack `0.08`; cross-video slack `0.03` |
  | Also | Lexical `LIKE` recall merged into vector hits; neighbor expand around seeds |
  | Follow-ups | `isContinuingFollowUp` → **reuse** prior `chunkId`s when client sends `priorChunkIds` |

  **Decision (open-chat abuse limits — locked / shipped):** (1) **rate limit per IP** — **10 messages / 60s** (`lib/rate-limit.ts`); (2) **max message length** — **2000 characters**. Return clear `429` / `400`; do not call Gemini when over limit.

  **Google retention (background):** Free Tier **1 day**; Paid Tier **55 days**. Cross-visit restore is already out of MVP (reload = fresh chat). **In-tab expiry** (tab left open past Free-Tier TTL) uses the soft-restart decision below — not a hard error.

  **Decision (chat session reset — locked):** Closing the browser window/tab or **reloading** the page **resets** the visible chat. There is **no** continuation of the old conversation. Do **not** restore `previousInteractionId` from **localStorage**, cookies, or Neon on load. Each new visit starts a **fresh** multi-turn chain with the system buddy (in-memory / React state only while the tab is open). **User inputs still land in Neon** (`chat_user_inputs`) for analytics — that is separate from the visible dialogue.

  **Decision (expired `previous_interaction_id` while tab still open — locked):** If the user leaves the tab open and Google’s stored interaction expires (Free Tier ≈ **1 day**), the next `interactions.create` with that id fails. **Do not** show a technical error or blank the composer. Instead: **silently start a new thread** (omit `previous_interaction_id` / clear client id, get a fresh `interactionId`), keep the composer usable, and show a short non-technical notice such as: *„Dein vorheriger Chat ist zu alt, wir fangen neu an.“* Prior Neon `chat_user_inputs` rows stay as-is (analytics). Optionally clear or visually separate old on-screen messages so the new thread is obvious — but never block input.

  **Multi-turn design (MVP — shipped)**

  - **Within one page session only:** client keeps `previousInteractionId`, prior user message, prior chunk IDs, and UI message list in memory; discard on unload/reload.
  - **If Gemini rejects an expired previous id:** soft-restart (new thread + friendly banner); do not surface stack traces / raw API errors.
  - **Retrieve** on new topics; **reuse prior chunks** when `isContinuingFollowUp(message)` and client sent `priorChunkIds`.
  - Sources are for **this turn’s** CONTEXT hits (retrieved or reused).

  **Flow (current)**

  1. `POST` `{ message, previousInteractionId?, buddyId?, priorUserMessage?, priorChunkIds? }` — if `buddyId` omitted, **resolve system buddy from DB**
  1b. **Enforce** max length (2000) + **per-IP rate limit** (10 / 60s)
  2. **Write user input to Neon** (always)
  3. If continuing follow-up + prior chunk IDs → **reuse**; else embed (optionally enriched) → `retrieveContextChunks` (candidate 12 → final ≤ 6)
  4. Build `system_instruction` with CONTEXT excerpts (`lib/chat.ts`)
  5. Stream `interactions.create` (`store: true`, model + fallbacks, optional `previous_interaction_id`)
  6. **SSE:** `sources` → `delta`* → `done` `{ interactionId, restarted? }` (or `error`)

  **Current practice notes:** server-only Route Handler; `@google/genai` Interactions streaming; embeddings **`gemini-embedding-001` @ 1536**; HNSW + cosine. Full BM25/RRF re-rankers stay **out of plan** (light lexical `LIKE` recall is already in `lib/search.ts`).

  **Source of truth:** [`app/api/chat/route.ts`](app/api/chat/route.ts), [`lib/chat.ts`](lib/chat.ts), [`lib/search.ts`](lib/search.ts) — older JSON-only sketches in this plan are obsolete.

- **1.5 Chat UI — locked / shipped:** The chat surface is **[shadcn/ui](https://ui.shadcn.com/)** (**base-nova**) in [`components/chat-panel.tsx`](components/chat-panel.tsx) (SSE client, markdown answers, YouTube timestamp source links, starter prompts).

  **Decision (load buddy ID via GET — locked):** UI does **not** hardcode a buddy UUID and does **not** read it from env. On mount, call **`GET /api/buddies/system`** (slim Route Handler: shared `getSystemBuddyId` / `SELECT … WHERE kind = 'system'`). Use the returned `id` for subsequent `POST /api/chat` (`buddyId`). No buddy ID constants in client code.

  **Decision (visible chat not persisted — locked):** On mount, start with an **empty** message list and **no** `previousInteractionId`. Do not hydrate chat history from localStorage or DB. Same as 1.4 session-reset: reload / new visit = fresh chat; Neon still stores inputs for evaluation only. If the API signals an expired interaction chain while the tab stayed open, show the soft-restart banner (*„Dein vorheriger Chat ist zu alt, wir fangen neu an.“*), clear `previousInteractionId`, and continue chatting — no error screen, composer stays enabled.

  **Decision (Buddy icon placeholder — locked for UI):** While no custom buddy icon is set (`buddies.icon` empty), the UI shows a **shadcn `Avatar` placeholder** (fallback initials e.g. “B” for Buddy). Choosing/uploading a real icon remains an **open later question** (user customization post-MVP / when own buddies exist) — it does **not** block 1.5; implement the placeholder rule now.

  **What it is:** Official **shadcn/ui** components (copy-paste via CLI into `components/ui`). Style preset: **base-nova** (Base UI primitives + Tailwind).

  **Install / registry (done):** `components.json`, `lib/utils`, and `components/ui/*` are in the repo. Add more via `bunx shadcn@latest add …` as needed.

  **Stack fit:** Next **16.4.x**, Tailwind **4.x**, React 19, bun; peers include `class-variance-authority`, `@base-ui/react`.

- **1.6 Smoke test + deploy — locked / shipped:** Manual checklist against the system buddy / Hormozi corpus, plus scripts `eval:retrieval` and `eval:chat-followup`.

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

**Priority 1 outcome (achieved):** User opens the app, sees a fixed buddy, holds a **continuous** chat (follow-ups allowed), and gets streamed paraphrased answers with sources for each turn.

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

**Decision (Auth timing — locked):** (1) MVP = open site, chat with system buddy `Buddy` + Hormozi corpus — **zero Auth**, no user buddies. (2) **Right after MVP**, session buddies + video + **ephemeral cleanup**; **Auth** so signing up **keeps** the buddy — post-MVP next phase, not MVP, not deferred indefinitely.

**Post-MVP outcome:** Try a personal buddy without an account; sign up to keep it; otherwise the session buddy and its data disappear.

---

## Open questions (walk next with Dayan)

1. **Background job runner (re-check before implement):** Confirm still “architecture only in MVP” vs minimal async path once Vercel timeouts + post-MVP video UI are concrete.
2. **Buddy icon (custom asset):** Still open for later user choice; **MVP UI rule locked** — shadcn Avatar placeholder until then (see 1.5).
3. **Auth provider:** Choose when starting the **post-MVP** Auth + own-buddies phase (Neon Auth / Managed Better Auth, or other). **Irrelevant to MVP.** Timing itself is locked in **Product sequence**.

## Order and milestones

Canonical order is the **Product sequence** block at the top of Priority 1. Short form:

1. **M1 – MVP** (Priority 1) — **done**; open access; system buddy `Buddy` + Hormozi corpus; chat without login  
2. **M2 – After MVP** — session buddies + video + **ephemeral cleanup**; **Auth** to keep a buddy permanently  

Rough total: M1 is shipped; M2 is the next release track.

## Deliberately out of plan (MVP)

Agents, icon upload, playlists, re-ranker, synchronous transcript loads inside `/api/chat`. **Auth**, **user-created buddies**, and **ephemeral cleanup** — out of **MVP**; they are the **next** phase after the test buddy works (see Product sequence).

## Important files (current)

- `db/schema.sql`, `scripts/db-migrate.ts`, `.env.example`
- `lib/ingest/*`, `lib/db.ts`, `lib/embed.ts`, `lib/chat.ts`, `lib/search.ts`, `lib/rate-limit.ts`, `lib/buddies.ts`
- `scripts/ingest.ts`, `scripts/download-transcripts.py`, `scripts/count-chunks.ts`
- `scripts/eval-retrieval.ts`, `scripts/eval-chat-followup.ts`
- `app/api/chat/route.ts`, `app/api/buddies/system/route.ts`
- `app/page.tsx`, `components/chat-panel.tsx`, `components/ui/*`
- `vercel.json` (`fra1`)
- [BuddAI_Overview.md](BuddAI_Overview.md), [README.md](README.md)
