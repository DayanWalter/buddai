# BuddAI – Overview

A clear summary of the **BuddAI** project (workspace `buddai`): the idea, the shared ingest pipeline, architecture, building blocks, and typical usage.

**Detail / implementation history:** [BuddAI_MVP_Plan.md](BuddAI_MVP_Plan.md) — locked decisions, schema notes, Priority 1 steps (shipped). Prefer **code + this overview** for current behavior; use the plan for rationale and post-MVP scope.

---

## Shared ingest pipeline

Every knowledge source — whether a local transcript file or, later, a video link from the web UI — goes through the **same pipeline**. There is no special path “script only” and no other path “UI only.” The script and the web UI are just **two entry points** into the same flow.

```
Source (file or URL)
        ↓
   Ingest pipeline
        ↓
   Finished chunks in the database
        ↓
   Chat can ask questions against them
```

### Pipeline phases

Exactly in this order (`lib/ingest/`):

1. **Normalize ID** — Derive a stable video/source ID from the link or file.
2. **Fetch or read transcript** — Load JSON from `data/transcripts/` (MVP) or later from a URL loader.
3. **Chunk** — Split into sections (~600 chars, ~80 overlap); keep timestamps (start/end).
4. **Embed** — `gemini-embedding-001` @ 1536, L2-normalize; batched + paced for Free-Tier RPM.
5. **Write to the database and set status** — Store chunks; set the source to `ready`, or to `failed` on error.

During processing the status moves `pending` → `processing` → `ready` or `failed`. Chat only uses sources with status **ready**.

---

## What BuddAI does

BuddAI is an **AI buddy**: you ask in the chat window, and the answer comes from that buddy’s knowledge — mainly from **video transcripts** (RAG over Neon pgvector).

A buddy is:

> **Persona** (name, icon, optional style)  
> **plus a scoped knowledge base** (only the videos/transcripts that belong to this buddy)

Answers stay close to the transcript; underneath, **sources** (video + timestamp) appear so you can verify them. Chat streams over **SSE**.

**Shipped MVP:** one system buddy named **`Buddy`**, seeded with a multi-video Alex Hormozi corpus (see `scripts/ingest.ts` / `SEED_VIDEOS`). Open site — **no login**.

**After MVP:** users can create **session-based buddies**, add a video, and chat; **ephemeral cleanup** deletes that data if they never create an account. **Auth** is the follow-on so signing up **keeps** the buddy permanently. System buddies stay seed/code-only (not fed via the public UI).

---

## Architecture

Two flows, clearly separated:

### Ingest knowledge

See above — the **shared ingest pipeline**.  
MVP entry: CLI (`bun run transcript:download`, `bun run db:ingest`).  
After MVP: entry via web UI (background job when wired, not blocking the chat).

### Answer questions

```
Question in chat
        ↓
  Find matching chunks for the active buddy
  (or reuse prior chunks on continuing follow-ups)
        ↓
  AI answers only from those chunks (SSE stream)
        ↓
  Show answer + sources
```

### System architecture (shipped)

```mermaid
flowchart TB
  subgraph client ["Frontend — Browser"]
    UI["Next.js App Router<br/>app/page.tsx + ChatPanel + shadcn<br/>no secrets, no buddy UUID hardcoded"]
  end

  subgraph edge ["Backend — same Next.js app server-side"]
    GET["GET /api/buddies/system"]
    POST["POST /api/chat · SSE"]
    LIB["lib/: db, search, embed, chat, rate-limit, ingest<br/>scripts/: migrate, ingest, download, eval"]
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

**Read as:** Browser hosts the **shadcn** chat UI. Chat/buddy calls hit **Next.js Route Handlers**. Persistence is **Neon Postgres with pgvector**; **Gemini** is called only from the server for embeddings and Interactions chat.

### Locked stack (summary)

- **Next.js 16** App Router, React 19, Tailwind 4, bun
- **Neon Postgres + pgvector** — `vector(1536)`, HNSW + cosine; tables `buddies`, `videos`, `chunks`, `chat_user_inputs`
- **Gemini** server-side: embeddings `gemini-embedding-001` @ 1536; chat `gemini-3.5-flash-lite` (fallback `gemini-3.1-flash-lite`) via Interactions (`store: true`, streaming)
- **Retrieval:** candidate pool 12 → diversify/expand → **final CONTEXT ≤ 6** chunks; continuing follow-ups can **reuse** prior chunk IDs
- **Abuse limits:** 10 messages / 60s / IP; max message length 2000
- **shadcn/ui** (base-nova) for the chat UI
- Deploy: **Vercel `fra1`** + Neon **`aws-eu-central-1`**

---

## Components

| Component | Role |
|-----------|------|
| **Chat UI** (`components/chat-panel.tsx`) | Ask questions, stream answers, show sources; load buddy via `GET /api/buddies/system` |
| **Chat API** (`POST /api/chat`) | Rate limit + max length; log user input; retrieve or reuse chunks; SSE (`sources` → `delta`* → `done`) |
| **Buddies** | Persona + ownership of the knowledge (`kind`, nullable `owner_id`) |
| **Videos / sources** | Links or files including processing status |
| **Chunks** | Text sections with timestamp and vector |
| **Ingest** | Shared pipeline (`lib/ingest/*`); CLI seed in `scripts/ingest.ts` |
| **System buddy** | Fixed seed: **`Buddy`** + Hormozi corpus |
| **User / session buddies** | After MVP: creatable without account; kept only with Auth |

Data model: `buddies`, `videos` (with status), `chunks` (embedding + times), `chat_user_inputs` (analytics). Chat always filters by the active buddy and `ready` videos.

---

## Typical use cases

1. **Ask about knowledge from videos** — answer from matching transcript sections including timestamps.
2. **Use the system buddy** — open the site, chat with **`Buddy`** over the Hormozi corpus.
3. **Feed a personal buddy with videos** (after MVP) — session buddy + video → pipeline → ask; sign up to keep, or ephemeral cleanup removes it.
4. **Keep a buddy** (after MVP, with Auth) — account keeps the buddy; without an account the session buddy is deleted.

---

## Delivery phases

### Priority 1 – MVP (shipped)

- One fixed system buddy **`Buddy`** (not editable)
- Knowledge via script/seed through the ingest pipeline (multi-video Hormozi corpus)
- Chat: question → chunks → streamed answer with sources; no login
- Eval harnesses: `eval:retrieval`, `eval:chat-followup`

### After MVP – Session buddies, video UI, ephemeral cleanup, Auth

- Create session buddies + submit video (same ingest pipeline; job runner when wired)
- Status visible in the UI
- **Ephemeral cleanup:** no account → session buddy + related data auto-deleted
- **Auth:** so users can **keep** their buddies permanently

---

## Deliberately out of scope (MVP)

- No agents / tool chains
- No login in Priority 1
- No custom icon upload (shadcn Avatar placeholder until later)
- No playlists or many extra source types
- No synchronous video loading inside the chat request
- No job-runner implementation in P1 (architecture-ready only; seed is a sync CLI)

---

## Current code status

**Priority 1 is implemented and deployed.** Schema, ingest, chat SSE, system-buddy UI, rate limits, multi-video seed, and eval scripts are in the repo. Next work is **post-MVP** (session buddies, video UI, ephemeral cleanup, Auth) — see [BuddAI_MVP_Plan.md](BuddAI_MVP_Plan.md).

---

## In short

**BuddAI** = chat with a buddy whose knowledge comes from transcripts.  
**One** ingest pipeline for every source: normalize → transcript → chunk → embed → store + status.  
Then: ask, find matching chunks (or reuse on follow-ups), answer clearly, show sources.  
**MVP (shipped):** one open system buddy over a Hormozi corpus; **after that:** session buddies + video UI + ephemeral cleanup, then Auth to retain.
