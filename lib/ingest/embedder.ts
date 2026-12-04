import { embedTexts } from "@/lib/embed";
import type { ChunkDraft, EmbeddedChunk, Embedder } from "@/lib/ingest/types";

/** Gemini embedder: gemini-embedding-001 @ 1536 + L2-normalize (via lib/embed). */
export class GeminiEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    return embedTexts(texts);
  }
}

// Free-tier embed RPM ~100/min — small batches + pacing (plan 1.2).
const DEFAULT_BATCH = 8;
const PACING_MS = 2500;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function embedChunks(
  drafts: ChunkDraft[],
  embedder: Embedder,
  batchSize = DEFAULT_BATCH,
): Promise<EmbeddedChunk[]> {
  const out: EmbeddedChunk[] = [];
  for (let i = 0; i < drafts.length; i += batchSize) {
    if (i > 0) await sleep(PACING_MS);
    const batch = drafts.slice(i, i + batchSize);
    const vectors = await embedder.embed(batch.map((d) => d.content));
    if (vectors.length !== batch.length) {
      throw new Error(
        `embedChunks: expected ${batch.length} vectors, got ${vectors.length}`,
      );
    }
    for (let j = 0; j < batch.length; j++) {
      out.push({ ...batch[j], embedding: vectors[j] });
    }
    console.log(
      `embedded ${Math.min(i + batchSize, drafts.length)}/${drafts.length}`,
    );
  }
  return out;
}
