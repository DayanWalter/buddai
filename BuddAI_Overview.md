# BuddAI – Overview

A clear summary of the **BuddAI** project (workspace `buddai`): the idea, the shared ingest pipeline, architecture, building blocks, and typical usage.

**Detail / implementation source of truth:** [BuddAI_MVP_Plan.md](BuddAI_MVP_Plan.md) — locked decisions, SQL/API sketches, Priority 1 steps. Prefer the plan when anything conflicts with this overview.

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

Exactly in this order:

1. **Normalize ID**  
   Derive a stable video/source ID from the link or file.

2. **Fetch or read transcript**  
   Either load the transcript from the video source or read an existing file.

3. **Chunk**  
   Split the transcript into meaningful sections; keep timestamps (start/end).

4. **Embed**  
   Turn each chunk into a vector (for similarity search).

5. **Write to the database and set status**  
   Store the chunks; set the source to `ready`, or to `failed` on error.

During processing the status moves `pending` → `processing` → `ready` or `failed`. Chat only uses sources with status **ready**.

---

## What BuddAI does

BuddAI is an **AI buddy**: you ask in the chat window, and the answer comes from that buddy’s knowledge — mainly from **video transcripts** (RAG over Neon pgvector).

A buddy is:

> **Persona** (name, icon, optional style)  
> **plus a scoped knowledge base** (only the videos/transcripts that belong to this buddy)

Answers are written **short and clearly**, but stay close to the transcript; underneath, **sources** (source + timestamp) appear so you can verify them.

**MVP:** one system buddy named **`Buddy`**, seeded with Alex Hormozi’s *13 Years Of Brutally Honest Business Advice in 90 Mins* (`KhFlD54nQrY`). Open site — **no login**.

**After MVP:** users can create **session-based buddies**, add a video, and chat; **ephemeral cleanup** deletes that data if they never create an account. **Auth** is the follow-on so signing up **keeps** the buddy permanently. System buddies stay seed/code-only (not fed via the public UI).

---

## Architecture

Two flows, clearly separated:

### Ingest knowledge

See above — the **shared ingest pipeline**.  
MVP: entry via script/seed.  
After MVP: entry via web UI (background job when wired, not blocking the chat).

### Answer questions

```
Question in chat
        ↓
  Find matching chunks for the active buddy
        ↓
  AI answers only from those chunks
        ↓
  Show answer + sources
```

### System architecture (MVP)

```mermaid
flowchart TB
  subgraph client ["Frontend — Browser"]
    UI["Next.js App Router pages<br/>app/page.tsx + shadcn components<br/>Chat UI only — no secrets, no buddy UUID hardcoded"]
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

**Read as:** Browser hosts the **shadcn** chat UI. Every chat/buddy call is an **HTTP hop** into **Next.js Route Handlers** (the backend boundary — same deployment, server-only code). Persistence is **Neon Postgres with pgvector**; **Gemini** is called only from the server for embeddings and Interactions chat.

### Locked stack (summary)

- **Next.js 16** App Router (workspace `buddai`), React 19, Tailwind 4, bun
- **Neon Postgres + pgvector** — `vector(1536)`, HNSW + cosine; tables include `buddies`, `videos`, `chunks`, `chat_user_inputs`
- **Gemini** server-side: embeddings `gemini-embedding-001` @ 1536; chat `gemini-3.5-flash-lite` via Interactions API (`store: true`)
- **shadcn/ui** (base-nova) in the browser for the chat UI
- Deploy e.g. via **Vercel** (align Neon region with Vercel region)

---

## Components

| Component | Role |
|-----------|------|
| **Chat UI** | Ask questions, see answers and sources (shadcn); load system buddy via `GET /api/buddies/system` |
| **Chat API** | Rate limits + max length; log user input to Neon; search chunks; Gemini answer |
| **Buddies** | Persona + ownership of the knowledge (`kind`, nullable `owner_id`) |
| **Videos / sources** | Links or files including processing status |
| **Chunks** | Text sections with timestamp and vector |
| **Ingest** | The shared pipeline (script or later job) |
| **System buddies** | Fixed examples, code/seed only (MVP: `Buddy`) |
| **User / session buddies** | After MVP: creatable without account; kept only with Auth |

Planned data model (lean): `buddies`, `videos` (with status), `chunks` (with embedding and times), `chat_user_inputs` (analytics). Chat always filters by the active buddy and `ready` videos.

---

## Typical use cases

1. **Ask about knowledge from videos**  
   “How does the expert explain topic X?” → answer from matching transcript sections including timestamps.

2. **Use the example buddy (MVP)**  
   Open the site, chat with **`Buddy`** (Hormozi seed); change nothing.

3. **Feed a personal buddy with videos** (after MVP)  
   Session buddy + video → pipeline → ask; sign up to keep, or ephemeral cleanup removes it.

4. **Keep a buddy** (after MVP, with Auth)  
   Account keeps the buddy; without an account the session buddy is deleted.

---

## Delivery phases

Aligned with [BuddAI_MVP_Plan.md](BuddAI_MVP_Plan.md):

### Priority 1 – MVP (open access)

- One fixed system buddy **`Buddy`** (not editable)
- Knowledge via script/seed (Hormozi `KhFlD54nQrY`) through the ingest pipeline
- Chat: question → chunks → answer with sources; no login
- **Execution rule (P1 only):** one **git commit per step** (1.1 → 1.6); do **not** bundle steps

### After MVP – Session buddies, video UI, ephemeral cleanup, Auth

- Create session buddies + submit video (same ingest pipeline; job runner when wired)
- Status visible in the UI
- **Ephemeral cleanup:** no account → session buddy + related data auto-deleted
- **Auth:** so users can **keep** their buddies permanently (IdP chosen when that phase starts)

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

The repo currently has mainly the **Next.js scaffold**. Chat, database, and ingest are built next per [BuddAI_MVP_Plan.md](BuddAI_MVP_Plan.md) (Priority 1 decisions locked).

---

## In short

**BuddAI** = chat with a buddy whose knowledge comes from transcripts.  
**One** ingest pipeline for every source: normalize → transcript → chunk → embed → store + status.  
Then: ask, find matching chunks, answer clearly, show sources.  
**MVP:** one open system buddy; **after that:** session buddies + video UI + ephemeral cleanup, then Auth to retain.
