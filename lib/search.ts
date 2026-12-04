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

/**
 * Short / anaphoric replies ("50", "ja", "20%") are bad standalone retrieval queries.
 * Reuse prior hits instead of embedding them alone.
 */
export function isShortFollowUp(message: string): boolean {
  const m = message.trim();
  if (!m || m.length > 48) return false;
  const lower = m.toLowerCase();
  const acknowledgements = new Set([
    "ja",
    "nein",
    "ok",
    "okay",
    "genau",
    "klar",
    "richtig",
    "yes",
    "no",
    "sure",
    "yep",
    "nope",
  ]);
  if (acknowledgements.has(lower)) return true;
  if (/^[\d\s.,€$£¥%+\-\/]+$/.test(m)) return true;
  const words = m.split(/\s+/).filter(Boolean);
  return words.length <= 3 && m.length <= 24;
}

/**
 * Embed text for vector search.
 * Full questions: current message only (prior turns pollute topic switches).
 * Short anaphoric replies without reusable chunks: light prior-user context only.
 */
export function buildRetrievalEmbedText(opts: {
  message: string;
  priorUserMessage?: string;
  enrichWithPriorUser?: boolean;
}): string {
  if (opts.enrichWithPriorUser && opts.priorUserMessage?.trim()) {
    return `${opts.priorUserMessage.trim()}\n${opts.message.trim()}`;
  }
  return opts.message.trim();
}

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

/** Reload prior-turn chunks by id (buddy-scoped). Preserves request order. */
export async function getChunksByIds(opts: {
  buddyId: string;
  chunkIds: number[];
}): Promise<ChunkHit[]> {
  const ids = [
    ...new Set(
      opts.chunkIds.filter((id) => Number.isInteger(id) && id > 0).slice(0, 5),
    ),
  ];
  if (ids.length === 0) return [];

  const rows = await sql`
    SELECT
      c.id,
      c.content,
      c.start_ms,
      c.end_ms,
      c.chunk_index,
      v.video_id AS source_video_id,
      v.title AS source_title,
      0::float8 AS distance
    FROM chunks c
    JOIN videos v ON v.id = c.video_id
    WHERE v.buddy_id = ${opts.buddyId}::uuid
      AND v.status = 'ready'
      AND c.id = ANY(${ids})
  `;

  const byId = new Map(
    (rows as ChunkHit[]).map((row) => [Number(row.id), row] as const),
  );
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is ChunkHit => row != null);
}
