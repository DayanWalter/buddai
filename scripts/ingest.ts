import { config } from "dotenv";

config({ path: ".env.local" });

/** System-buddy Hormozi corpus — primary seed + expanded Dayan backlog. */
const SEED_VIDEOS = [
  {
    id: "KhFlD54nQrY",
    title: "13 Years Of Brutally Honest Business Advice in 90 Mins",
  },
  {
    id: "NcD2t9qt-fM",
    title: "The Best SALES TRAINING On The Internet",
  },
  {
    id: "VBoRLJimVzc",
    title:
      "If I Wanted to Become a Millionaire In 2024, This is What I'd Do [FULL BLUEPRINT]",
  },
  {
    id: "JE2_7elAcxM",
    title: "How to Sell Better than 99% Of People (4 HOUR ULTIMATE GUIDE)",
  },
] as const;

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

  const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const videos = only.length
    ? SEED_VIDEOS.filter((v) => only.includes(v.id))
    : SEED_VIDEOS;

  if (videos.length === 0) {
    throw new Error(
      `No matching seed videos for args: ${only.join(", ") || "(none)"}`,
    );
  }

  for (const video of videos) {
    console.log(`\n--- ingest ${video.id}: ${video.title} ---`);
    const result = await ingestVideo({
      buddyId,
      source: video.id,
      url: `https://www.youtube.com/watch?v=${video.id}`,
      title: video.title,
      transcriptPath: `data/transcripts/${video.id}.json`,
    });
    console.log(
      `ingested ${result.videoId}: ${result.chunkCount} chunks (status ready)`,
    );
  }

  const summary = await sql`
    SELECT v.video_id, v.title, v.status,
           (SELECT count(*)::int FROM chunks c WHERE c.video_id = v.id) AS chunks
    FROM videos v
    WHERE v.buddy_id = ${buddyId}::uuid
    ORDER BY v.created_at
  `;
  console.log("\nBuddy corpus:");
  console.table(summary);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
