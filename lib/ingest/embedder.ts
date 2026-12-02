import { embedTexts } from "@/lib/embed";
import type { ChunkDraft, EmbeddedChunk, Embedder } from "@/lib/ingest/types";

/** Gemini embedder: gemini-embedding-001 @ 1536 + L2-normalize (via lib/embed). */
export class GeminiEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    return embedTexts(texts);
  }
}

const DEFAULT_BATCH = 32;

export async function embedChunks(
  drafts: ChunkDraft[],
  embedder: Embedder,
  batchSize = DEFAULT_BATCH,
): Promise<EmbeddedChunk[]> {
  const out: EmbeddedChunk[] = [];
  for (let i = 0; i < drafts.length; i += batchSize) {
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
  }
  return out;
}
