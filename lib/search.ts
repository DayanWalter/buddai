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
 * Wider band for chat seed selection so diversify can reach mid-video
 * argument chunks, not only the overlapping intro cluster.
 */
export const RETRIEVAL_DISTANCE_SLACK = 0.08;
/**
 * Other videos must sit this close to the best hit, or they are dropped.
 * Stops weak cross-video noise (e.g. unrelated sales analogies).
 */
export const CROSS_VIDEO_DISTANCE_SLACK = 0.03;
/** Vector search candidate pool before diversify / expand. */
export const SEARCH_CANDIDATE_LIMIT = 12;
/** Max diversified seeds to expand around. */
export const SEARCH_SEED_LIMIT = 4;
/** Skip same-video hits closer than this chunk_index gap (seed selection). */
export const MIN_CHUNK_INDEX_GAP = 2;
/**
 * After expand, skip only immediate neighbors so a continuous argument arc
 * still yields every-other chunk (less caption overlap, more distinct beats).
 */
export const FINAL_CHUNK_INDEX_GAP = 1;
/** Pull this many chunks forward from the best (primary) seed. */
export const FORWARD_EXPAND = 4;
/** Pull this many chunks backward from the best (primary) seed. */
export const BACKWARD_EXPAND = 1;
/** Smaller ±radius for non-primary seeds. */
export const SECONDARY_NEIGHBOR_RADIUS = 1;
/** Soft cap after neighbor expand, before final diversify. */
export const EXPAND_HIT_CAP = 16;
/** Cap CONTEXT size after post-expand diversify. */
export const FINAL_HIT_LIMIT = 6;

/**
 * Short / anaphoric replies that depend on prior turn context.
 * Bad as standalone retrieval queries — reuse prior chunks (or enrich embed).
 */
export function isShortFollowUp(message: string): boolean {
  return isContinuingFollowUp(message);
}

/**
 * Topic-continuing follow-ups: pronouns / “why is that” / “tell me more”
 * without introducing a clear new subject for fresh search.
 */
export function isContinuingFollowUp(message: string): boolean {
  const trimmedMessage = message.trim();
  if (!trimmedMessage || trimmedMessage.length > 120) return false;
  const lower = trimmedMessage.toLowerCase().replace(/[?!.,;:]+$/g, "").trim();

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
  if (/^[\d\s.,€$£¥%+\-\/]+$/.test(trimmedMessage)) return true;

  const continuingPatterns = [
    /^what do you (think|mean)(,|\s+why|\s+about (that|this|it))?\s*$/i,
    /^what do you think,?\s+why is that\b/i,
    /^why (is|was|are|do|does|did|would|should) (that|this|it)\b/i,
    /^why is that\b/i,
    /^(and )?why(\s+is that)?\s*$/i,
    /^(can you )?(explain|expand|elaborate)( on)? (that|this|it)( more| further)?\s*$/i,
    /^(can you )?(explain|expand|elaborate) more\b/i,
    /^tell me more\b/i,
    /^go on\b/i,
    /^what about (that|this|it)\??\s*$/i,
    /^(how|why) so\??\s*$/i,
    /^say more\b/i,
    /^more detail(s)?\b/i,
  ];
  if (continuingPatterns.some((re) => re.test(lower))) return true;

  const words = trimmedMessage.split(/\s+/).filter(Boolean);
  if (words.length <= 3 && trimmedMessage.length <= 24) return true;
  // Slightly longer but mostly referential glue — no new topical nouns
  if (words.length <= 8 && trimmedMessage.length <= 64) {
    const contentTerms = queryTerms(trimmedMessage).filter(
      (t) =>
        !["think", "mean", "explain", "detail", "detailed", "more"].includes(t),
    );
    if (contentTerms.length === 0) return true;
  }
  return false;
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
export function filterHitsByDistance(
  hits: ChunkHit[],
  slack: number = RELATIVE_DISTANCE_SLACK,
): ChunkHit[] {
  const withinAbs = hits.filter((h) => h.distance <= ABSOLUTE_MAX_DISTANCE);
  if (withinAbs.length === 0) return [];
  const best = Math.min(...withinAbs.map((h) => h.distance));
  return withinAbs.filter((h) => h.distance <= best + slack);
}

/**
 * Keep the best hit's video freely; other videos only if nearly as close.
 */
export function filterCrossVideoHits(
  hits: ChunkHit[],
  slack: number = CROSS_VIDEO_DISTANCE_SLACK,
): ChunkHit[] {
  if (hits.length === 0) return [];
  const sorted = [...hits].sort(
    (a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index,
  );
  const primaryVideo = sorted[0].source_video_id;
  const best = sorted[0].distance;
  return hits.filter(
    (h) =>
      h.source_video_id === primaryVideo || h.distance <= best + slack,
  );
}

/**
 * Greedy diversity: keep ranking order, but skip same-video hits whose
 * chunk_index is within `minGap` of an already chosen seed.
 */
export function diversifyHits(
  hits: ChunkHit[],
  opts?: { seedLimit?: number; minGap?: number },
): ChunkHit[] {
  const seedLimit = opts?.seedLimit ?? SEARCH_SEED_LIMIT;
  const minGap = opts?.minGap ?? MIN_CHUNK_INDEX_GAP;
  const seeds: ChunkHit[] = [];

  for (const hit of hits) {
    if (seeds.length >= seedLimit) break;
    const tooClose = seeds.some(
      (s) =>
        s.source_video_id === hit.source_video_id &&
        Math.abs(s.chunk_index - hit.chunk_index) <= minGap,
    );
    if (tooClose) continue;
    seeds.push(hit);
  }

  return seeds;
}

function sortHitsForContext(hits: ChunkHit[]): ChunkHit[] {
  return [...hits].sort((a, b) => {
    if (a.source_video_id !== b.source_video_id) {
      return a.source_video_id.localeCompare(b.source_video_id);
    }
    if (a.chunk_index !== b.chunk_index) return a.chunk_index - b.chunk_index;
    return a.distance - b.distance;
  });
}

/** Load same-video chunks in an inclusive chunk_index range. */
async function fetchChunkRange(opts: {
  buddyId: string;
  seed: ChunkHit;
  lo: number;
  hi: number;
}): Promise<ChunkHit[]> {
  const { buddyId, seed, lo, hi } = opts;

  const rows = await sql`
    SELECT
      c.id,
      c.content,
      c.start_ms,
      c.end_ms,
      c.chunk_index,
      v.video_id AS source_video_id,
      v.title AS source_title,
      ${seed.distance}::float8 AS distance
    FROM chunks c
    JOIN videos v ON v.id = c.video_id
    WHERE v.buddy_id = ${buddyId}::uuid
      AND v.status = 'ready'
      AND v.video_id = ${seed.source_video_id}
      AND c.chunk_index BETWEEN ${lo} AND ${hi}
    ORDER BY c.chunk_index
  `;

  return rows as ChunkHit[];
}

/**
 * Expand seeds: primary (best) seed gets forward-heavy window so argument /
 * framework continuations enter CONTEXT; secondary seeds get a small ±radius.
 */
export async function expandChunkNeighbors(opts: {
  buddyId: string;
  seeds: ChunkHit[];
  expandCap?: number;
}): Promise<ChunkHit[]> {
  const expandCap = opts.expandCap ?? EXPAND_HIT_CAP;
  if (opts.seeds.length === 0) return [];

  const primary = [...opts.seeds].sort(
    (a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index,
  )[0];

  const byId = new Map<number, ChunkHit>();
  for (const seed of opts.seeds) {
    byId.set(Number(seed.id), seed);
  }

  for (const seed of opts.seeds) {
    const isPrimary = Number(seed.id) === Number(primary.id);
    const lo = Math.max(
      0,
      seed.chunk_index -
        (isPrimary ? BACKWARD_EXPAND : SECONDARY_NEIGHBOR_RADIUS),
    );
    const hi =
      seed.chunk_index +
      (isPrimary ? FORWARD_EXPAND : SECONDARY_NEIGHBOR_RADIUS);

    const neighbors = await fetchChunkRange({
      buddyId: opts.buddyId,
      seed,
      lo,
      hi,
    });
    for (const row of neighbors) {
      const id = Number(row.id);
      if (!byId.has(id)) byId.set(id, row);
    }
  }

  return [...byId.values()]
    .sort((a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index)
    .slice(0, expandCap);
}

const QUERY_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "about",
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "where",
  "when",
  "why",
  "how",
  "do",
  "does",
  "did",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "am",
  "i",
  "you",
  "we",
  "they",
  "he",
  "she",
  "it",
  "my",
  "your",
  "our",
  "their",
  "me",
  "think",
  "thought",
  "know",
  "tell",
  "say",
  "said",
  "please",
  "can",
  "could",
  "would",
  "should",
  "will",
  "just",
  "any",
  "some",
  "this",
  "that",
  "these",
  "those",
  "company",
  "companies",
  "business",
  "businesses",
  "people",
  "thing",
  "things",
  "like",
  "also",
  "very",
  "really",
  "much",
  "many",
  "get",
  "got",
  "make",
  "made",
]);

/** Significant query tokens for lexical pinning (min length 3). */
export function queryTerms(queryText: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of queryText.match(/[A-Za-z0-9äöüÄÖÜß]+/g) ?? []) {
    const t = raw.toLowerCase();
    if (QUERY_STOPWORDS.has(t) || seen.has(t)) continue;
    // Keep short acronyms as typed (CAC, LTV, AI); otherwise min length 3
    const isAcronym = raw.length <= 4 && raw === raw.toUpperCase() && /[A-Z]/.test(raw);
    if (!isAcronym && t.length < 3) continue;
    if (isAcronym && raw.length < 2) continue;
    seen.add(t);
    terms.push(t);
  }
  return terms;
}

export function hitMatchesQueryTerms(hit: ChunkHit, terms: string[]): boolean {
  if (terms.length === 0) return false;
  const content = hit.content.toLowerCase();
  return terms.some((t) => content.includes(t));
}

/**
 * Prefer lexical matches, then hits closest to the primary seed index.
 */
function selectPinnedToLimit(
  pinned: ChunkHit[],
  limit: number,
  primarySeed: ChunkHit,
  lexicalIds: Set<number>,
): ChunkHit[] {
  const lexical = pinned.filter((h) => lexicalIds.has(Number(h.id)));
  const rest = pinned
    .filter((h) => !lexicalIds.has(Number(h.id)))
    .sort(
      (a, b) =>
        Math.abs(a.chunk_index - primarySeed.chunk_index) -
          Math.abs(b.chunk_index - primarySeed.chunk_index) ||
        a.distance - b.distance,
    );

  const out: ChunkHit[] = [];
  const seen = new Set<number>();
  for (const h of [...lexical, ...rest]) {
    const id = Number(h.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * After expand: pin query-term hits + primary-seed window so short captions
 * (e.g. "SaaS") are not dropped by every-other diversify; fill the rest.
 */
export function finalizeContextHits(
  hits: ChunkHit[],
  opts?: {
    finalLimit?: number;
    minGap?: number;
    primaryMinSlots?: number;
    primarySeed?: ChunkHit;
    queryText?: string;
  },
): ChunkHit[] {
  const finalLimit = opts?.finalLimit ?? FINAL_HIT_LIMIT;
  const minGap = opts?.minGap ?? FINAL_CHUNK_INDEX_GAP;
  if (hits.length === 0) return [];

  const byDistance = [...hits].sort(
    (a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index,
  );
  const primarySeed =
    opts?.primarySeed ??
    byDistance[0];
  const terms = queryTerms(opts?.queryText ?? "");

  const lexicalHits = hits.filter((h) => hitMatchesQueryTerms(h, terms));
  const lexicalIds = new Set(lexicalHits.map((h) => Number(h.id)));

  const windowLo = Math.max(0, primarySeed.chunk_index - BACKWARD_EXPAND);
  const windowHi = primarySeed.chunk_index + FORWARD_EXPAND;
  const windowHits = hits.filter(
    (h) =>
      h.source_video_id === primarySeed.source_video_id &&
      h.chunk_index >= windowLo &&
      h.chunk_index <= windowHi,
  );

  const pinnedById = new Map<number, ChunkHit>();
  for (const h of [...lexicalHits, ...windowHits]) {
    pinnedById.set(Number(h.id), h);
  }
  let pinned = [...pinnedById.values()];

  if (pinned.length > finalLimit) {
    pinned = selectPinnedToLimit(pinned, finalLimit, primarySeed, lexicalIds);
  }

  const pinnedIds = new Set(pinned.map((h) => Number(h.id)));
  const remaining = byDistance.filter((h) => !pinnedIds.has(Number(h.id)));
  const fillSlots = Math.max(0, finalLimit - pinned.length);

  // Prefer filling from primary video first, then other videos.
  const primaryVideo = primarySeed.source_video_id;
  const remainingPrimary = remaining.filter(
    (h) => h.source_video_id === primaryVideo,
  );
  const remainingOther = remaining.filter(
    (h) => h.source_video_id !== primaryVideo,
  );
  const primaryFill = diversifyHits(remainingPrimary, {
    seedLimit: fillSlots,
    minGap,
  });
  const otherFill = diversifyHits(remainingOther, {
    seedLimit: Math.max(0, fillSlots - primaryFill.length),
    minGap,
  });

  return sortHitsForContext([...pinned, ...primaryFill, ...otherFill]).slice(
    0,
    finalLimit,
  );
}

export async function searchChunks(opts: {
  buddyId: string;
  queryEmbedding: number[];
  limit?: number;
}): Promise<ChunkHit[]> {
  const limit = opts.limit ?? SEARCH_CANDIDATE_LIMIT;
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

  return rows as ChunkHit[];
}

/** Distance assigned to lexical recall hits so they can win primary selection. */
export const LEXICAL_INJECT_DISTANCE = 0.2;

const LEXICAL_SEARCH_SKIP = new Set([
  "explain",
  "sentence",
  "detailed",
  "detail",
  "details",
  "about",
  "think",
  "meaning",
  "should",
  "would",
  "could",
  "please",
  "thanks",
  "thank",
  "which",
  "where",
  "there",
  "their",
  "these",
  "those",
  "something",
  "anything",
  "everything",
  // Too common alone — need multi-term overlap to inject
  "sales",
  "money",
  "people",
  "business",
  "company",
  "companies",
  "framework",
  "process",
  "training",
  "relate",
  "related",
  "relation",
]);

/**
 * Keyword recall: fetch by distinctive terms, score by how many query terms
 * appear in the chunk, keep multi-term hits (avoids "sales" hijacking primary).
 */
export async function searchChunksByTerms(opts: {
  buddyId: string;
  queryText: string;
  limit?: number;
}): Promise<ChunkHit[]> {
  const limit = opts.limit ?? 6;
  const terms = queryTerms(opts.queryText)
    .filter((t) => t.length >= 5 && !LEXICAL_SEARCH_SKIP.has(t))
    .sort((a, b) => b.length - a.length)
    .slice(0, 5);
  if (terms.length === 0) return [];

  const byId = new Map<number, ChunkHit & { _score?: number }>();

  for (const term of terms) {
    const pattern = `%${term}%`;
    const rows = await sql`
      SELECT
        c.id,
        c.content,
        c.start_ms,
        c.end_ms,
        c.chunk_index,
        v.video_id AS source_video_id,
        v.title AS source_title,
        ${LEXICAL_INJECT_DISTANCE}::float8 AS distance
      FROM chunks c
      JOIN videos v ON v.id = c.video_id
      WHERE v.buddy_id = ${opts.buddyId}::uuid
        AND v.status = 'ready'
        AND lower(c.content) LIKE ${pattern}
      ORDER BY c.id
      LIMIT 12
    `;
    for (const row of rows as ChunkHit[]) {
      const id = Number(row.id);
      const prev = byId.get(id);
      if (!prev) byId.set(id, { ...row, _score: 1 });
      else prev._score = (prev._score ?? 1) + 1;
    }
  }

  const scored = [...byId.values()].map((h) => {
    const content = h.content.toLowerCase();
    const score = terms.reduce(
      (n, t) => n + (content.includes(t) ? 1 : 0),
      0,
    );
    return { ...h, _score: score };
  });

  const minScore = terms.length >= 2 ? 2 : 1;
  return scored
    .filter((h) => (h._score ?? 0) >= minScore)
    .sort((a, b) => (b._score ?? 0) - (a._score ?? 0) || a.id - b.id)
    .slice(0, limit)
    .map(({ _score: _s, ...hit }) => hit);
}

function mergeHitsById(primary: ChunkHit[], extra: ChunkHit[]): ChunkHit[] {
  const byId = new Map<number, ChunkHit>();
  for (const h of primary) byId.set(Number(h.id), h);
  for (const h of extra) {
    const id = Number(h.id);
    const prev = byId.get(id);
    if (!prev || h.distance < prev.distance) byId.set(id, h);
  }
  return [...byId.values()].sort(
    (a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index,
  );
}

/**
 * Full chat retrieval: vector + lexical recall → filters → diversify →
 * forward-expand primary → pin lexical/window → thin for CONTEXT.
 */
export async function retrieveContextChunks(opts: {
  buddyId: string;
  queryEmbedding: number[];
  queryText?: string;
}): Promise<ChunkHit[]> {
  const rawVector = await searchChunks({
    buddyId: opts.buddyId,
    queryEmbedding: opts.queryEmbedding,
    limit: SEARCH_CANDIDATE_LIMIT,
  });
  const rawLexical = opts.queryText?.trim()
    ? await searchChunksByTerms({
        buddyId: opts.buddyId,
        queryText: opts.queryText,
      })
    : [];
  const raw = mergeHitsById(rawVector, rawLexical);
  const inBand = filterHitsByDistance(raw, RETRIEVAL_DISTANCE_SLACK);
  const candidates = filterCrossVideoHits(inBand, CROSS_VIDEO_DISTANCE_SLACK);
  const seeds = diversifyHits(candidates, {
    seedLimit: SEARCH_SEED_LIMIT,
    minGap: MIN_CHUNK_INDEX_GAP,
  });
  const primarySeed =
    [...seeds].sort(
      (a, b) => a.distance - b.distance || a.chunk_index - b.chunk_index,
    )[0] ?? candidates[0];
  const expanded = await expandChunkNeighbors({
    buddyId: opts.buddyId,
    seeds,
  });
  return finalizeContextHits(expanded, {
    finalLimit: FINAL_HIT_LIMIT,
    minGap: FINAL_CHUNK_INDEX_GAP,
    primarySeed,
    queryText: opts.queryText,
  });
}

/** Reload prior-turn chunks by id (buddy-scoped). Preserves request order. */
export async function getChunksByIds(opts: {
  buddyId: string;
  chunkIds: number[];
}): Promise<ChunkHit[]> {
  const ids = [
    ...new Set(
      opts.chunkIds
        .filter((id) => Number.isInteger(id) && id > 0)
        .slice(0, FINAL_HIT_LIMIT),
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
