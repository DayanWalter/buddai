import { sql } from "@/lib/db";

export type ChunkHit = {
  id: number;
  content: string;
  start_ms: number | null;
  end_ms: number | null;
  chunk_index: number;
  source_video_id: string;
  source_title: string | null;
  distance: number;
};

/** Hard-drop cosine distances above this (clearly irrelevant). */
export const ABSOLUTE_MAX_DISTANCE = 0.5;
/** Keep hits within bestDistance + slack (preserves top hit). */
export const RELATIVE_DISTANCE_SLACK = 0.025;

/** Filter weak retrieval hits: absolute max, then relative band around the best. */
export function filterHitsByDistance(hits: ChunkHit[]): ChunkHit[] {
  const withinAbs = hits.filter((h) => h.distance <= ABSOLUTE_MAX_DISTANCE);
  if (withinAbs.length === 0) return [];
  const best = Math.min(...withinAbs.map((h) => h.distance));
  return withinAbs.filter((h) => h.distance <= best + RELATIVE_DISTANCE_SLACK);
}

export async function searchChunks(opts: {
  buddyId: string;
  queryEmbedding: number[];
  limit?: number;
}): Promise<ChunkHit[]> {
  const limit = opts.limit ?? 5;
  const embedding = JSON.stringify(opts.queryEmbedding);

  const rows = await sql`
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
    WHERE v.buddy_id = ${opts.buddyId}::uuid
      AND v.status = 'ready'
    ORDER BY distance
    LIMIT ${limit}
  `;

  return filterHitsByDistance(rows as ChunkHit[]);
}
