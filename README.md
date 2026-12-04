# BuddAI

Transcript-RAG buddy chat: ask a system buddy questions grounded in video transcripts (Neon pgvector + Gemini).

## Stack

- Next.js 16 App Router, React 19, Tailwind 4, bun
- Neon Postgres + pgvector (`vector(1536)`, HNSW cosine)
- Gemini: `gemini-embedding-001` @ 1536, chat via Interactions API (`gemini-3.5-flash-lite`)
- UI: [shadcn/ui](https://ui.shadcn.com/) (base-nova)

## Setup

1. Copy env and fill secrets:

```bash
cp .env.example .env.local
# DATABASE_URL=…  (Neon pooled URL)
# GEMINI_API_KEY=…
```

2. Install and migrate:

```bash
bun install
bun run db:migrate
```

3. Seed the system buddy **Buddy** + Hormozi video `KhFlD54nQrY` (requires transcript under `data/transcripts/`):

```bash
# If JSON missing, download via ai-advisor script (see BuddAI_MVP_Plan.md §1.3)
bun run db:ingest
```

4. Dev server:

```bash
bun dev
```

Open [http://localhost:3000](http://localhost:3000). Chat loads the system buddy via `GET /api/buddies/system` (no hardcoded buddy UUID).

## Scripts

| Script | Purpose |
|--------|---------|
| `bun run db:migrate` | Apply `db/schema.sql` to Neon |
| `bun run db:ingest` | Ensure system buddy + ingest seed video |
| `bun dev` | Local Next.js app |
| `bun run build` | Production build |

## Deploy (Vercel)

Neon project region for MVP: **`aws-eu-central-1`** (Frankfurt). App Functions region: **`fra1`** (`vercel.json`) — keep them co-located.

```bash
vercel link   # or first deploy creates the project
vercel env add DATABASE_URL
vercel env add GEMINI_API_KEY
vercel --prod
```

Production: [https://buddai.vercel.app](https://buddai.vercel.app) (Functions region `fra1`, Neon `aws-eu-central-1`).

Set the same keys in the Vercel dashboard if preferred. Use the **pooled** Neon URL for the app.

## Smoke checklist (Priority 1.6)

Against the system buddy / Hormozi seed `KhFlD54nQrY`:

1. **Pricing / wealthy-first** — on-topic answer from the video framing.
2. **Premium vs mass-market examples (e.g. Tesla)** — answer + sources with `KhFlD54nQrY` timestamps.
3. **Out-of-scope fact** (e.g. capital of France) — buddy says it doesn’t know; no invented transcript claim.

## Docs

- [BuddAI_Overview.md](./BuddAI_Overview.md)
- [BuddAI_MVP_Plan.md](./BuddAI_MVP_Plan.md)
