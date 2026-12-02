import { config } from "dotenv";

config({ path: ".env.local" });

const SEED_VIDEO_ID = "KhFlD54nQrY";
const SEED_TITLE =
  "13 Years Of Brutally Honest Business Advice in 90 Mins";
const SEED_URL = `https://www.youtube.com/watch?v=${SEED_VIDEO_ID}`;
const TRANSCRIPT_PATH = `data/transcripts/${SEED_VIDEO_ID}.json`;

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL missing — set it in .env.local");
  }
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY missing — set it in .env.local");
  }

  const { sql } = await import("../lib/db");
  const { ingestVideo } = await import("../lib/ingest");

  async function ensureSystemBuddy(): Promise<string> {
    const existing = await sql`
      SELECT id FROM buddies WHERE kind = 'system' ORDER BY created_at ASC LIMIT 1
    `;
    if (existing[0]?.id) {
      return String(existing[0].id);
    }

    const inserted = await sql`
      INSERT INTO buddies (name, kind, icon)
      VALUES ('Buddy', 'system', NULL)
      RETURNING id
    `;
    return String(inserted[0].id);
  }

  const buddyId = await ensureSystemBuddy();
  console.log("system buddy:", buddyId);

  const result = await ingestVideo({
    buddyId,
    source: SEED_VIDEO_ID,
    url: SEED_URL,
    title: SEED_TITLE,
    transcriptPath: TRANSCRIPT_PATH,
  });

  console.log(
    `ingested ${result.videoId}: ${result.chunkCount} chunks (status ready)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
