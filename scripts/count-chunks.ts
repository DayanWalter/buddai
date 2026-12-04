/**
 * Dry-run: count ingest chunks for local transcript JSON(s) — no embed, no DB.
 *
 *   bun run transcript:chunks -- KYqEK_T_5M4
 *   bun run transcript:chunks --   # all data/transcripts/*.json
 */
import { readdir } from "fs/promises";
import { resolve } from "path";
import { chunkTranscript } from "../lib/ingest/chunk";
import { loadTranscriptFromFile } from "../lib/ingest/transcript";

const EMBED_BATCH = 8;

async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const dir = resolve("data/transcripts");

  let paths: string[];
  if (args.length) {
    paths = args.map((id) => resolve(dir, `${id}.json`));
  } else {
    const files = await readdir(dir);
    paths = files
      .filter((f) => f.endsWith(".json"))
      .map((f) => resolve(dir, f))
      .sort();
  }

  let totalChunks = 0;
  let totalBatches = 0;
  const rows: {
    videoId: string;
    chunks: number;
    embedBatches: number;
    chars: number;
  }[] = [];

  for (const path of paths) {
    const transcript = await loadTranscriptFromFile(path);
    const drafts = chunkTranscript(transcript);
    const batches = Math.ceil(drafts.length / EMBED_BATCH);
    totalChunks += drafts.length;
    totalBatches += batches;
    rows.push({
      videoId: transcript.videoId,
      chunks: drafts.length,
      embedBatches: batches,
      chars: transcript.segments.reduce((n, s) => n + s.text.length, 0),
    });
  }

  console.table(rows);
  console.log(
    `\nTotal: ${totalChunks} chunks ≈ ${totalBatches} embed API calls (batch=${EMBED_BATCH})`,
  );
  console.log(
    "Note: Free-tier embed RPM ~100/min; daily quota depends on your Gemini plan.",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
