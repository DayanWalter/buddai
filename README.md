# BuddAI

Transcript-RAG buddy chat: ask a system buddy questions grounded in video transcripts (Neon pgvector + Gemini). Open site — no login.

## Stack

- Next.js 16 App Router, React 19, Tailwind 4, bun
- Neon Postgres + pgvector (`vector(1536)`, HNSW cosine)
- Gemini: embeddings `gemini-embedding-001` @ 1536; chat via Interactions API (`gemini-3.5-flash-lite`, fallback `gemini-3.1-flash-lite`)
- UI: [shadcn/ui](https://ui.shadcn.com/) (base-nova)

## Setup

1. Copy env and fill secrets:

```bash
cp .env.example .env.local
# DATABASE_URL=…          (Neon pooled URL)
# GEMINI_API_KEY=…
# DATABASE_URL_DIRECT=…   (optional — migrations / CREATE INDEX)
```

2. Install and migrate:

```bash
bun install
bun run db:migrate
```

3. Transcripts + seed (system buddy **Buddy** + Hormozi corpus in `scripts/ingest.ts`):

```bash
pip install -r requirements.txt
# Download any missing IDs, e.g.:
# bun run transcript:download -- KhFlD54nQrY NcD2t9qt-fM …
bun run db:ingest
```

`db:ingest` ensures the system buddy and ingests all seed videos that have JSON under `data/transcripts/`. Pass video IDs as CLI args to ingest a subset.

4. Dev server:

```bash
bun dev
```

Open [http://localhost:3000](http://localhost:3000). Chat loads the system buddy via `GET /api/buddies/system` (no hardcoded buddy UUID). Answers stream over SSE from `POST /api/chat`.

## Scripts

| Script | Purpose |
|--------|---------|
| `bun run db:migrate` | Apply `db/schema.sql` to Neon |
| `bun run db:ingest` | Ensure system buddy + ingest seed videos |
| `bun run transcript:download` | YouTube captions → `data/transcripts/{id}.json` (+ `.txt`) |
| `bun run transcript:chunks` | Dry-run chunk counts (no embed/DB) |
| `bun run eval:retrieval` | Offline retrieval harness |
| `bun run eval:chat-followup` | Live multi-turn SSE smoke vs `localhost:3000` |
| `bun dev` | Local Next.js app |
| `bun run build` | Production build |
| `bun run lint` | ESLint |

## Deploy (Vercel)

Neon project region: **`aws-eu-central-1`** (Frankfurt). App Functions region: **`fra1`** (`vercel.json`) — keep them co-located.

```bash
vercel link   # or first deploy creates the project
vercel env add DATABASE_URL
vercel env add GEMINI_API_KEY
vercel --prod
```

Production: [https://buddai.vercel.app](https://buddai.vercel.app).

Use the **pooled** Neon URL for the app. Optional: `DATABASE_URL_DIRECT` for migrations.

## Smoke checklist

Against the system buddy / Hormozi corpus:

1. **Pricing / wealthy-first** — on-topic answer from the video framing.
2. **Premium vs mass-market examples (e.g. Tesla)** — answer + sources with timestamps.
3. **Out-of-scope fact** (e.g. capital of France) — buddy says it doesn’t know; no invented transcript claim.
4. **Follow-up** (“why is that?”) — stays on the prior topic (chunk reuse / interaction chain).

## Docs

- [BuddAI_Overview.md](./BuddAI_Overview.md)
- [BuddAI_MVP_Plan.md](./BuddAI_MVP_Plan.md)
