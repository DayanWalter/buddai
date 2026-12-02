import { resolve } from "path";
import { chunkTranscript } from "@/lib/ingest/chunk";
import { GeminiEmbedder, embedChunks } from "@/lib/ingest/embedder";
import { normalizeVideoId } from "@/lib/ingest/normalize";
import { NeonIngestStore } from "@/lib/ingest/store";
import { loadTranscriptFromFile } from "@/lib/ingest/transcript";
import type {
  Embedder,
  IngestStore,
  IngestVideoInput,
} from "@/lib/ingest/types";

export type IngestVideoResult = {
  videoId: string;
  chunkCount: number;
};

function resolveTranscriptPath(input: IngestVideoInput, videoId: string): string {
  if (input.transcriptPath) return resolve(input.transcriptPath);
  if (/\.(json|txt)$/i.test(input.source)) return resolve(input.source);
  return resolve(`data/transcripts/${videoId}.json`);
}

/**
 * Shared five-phase ingest orchestrator.
 * Callable from seed CLI (1.3) and later background jobs (P2) — no job runner here.
 */
export async function ingestVideo(
  input: IngestVideoInput,
  deps?: { store?: IngestStore; embedder?: Embedder },
): Promise<IngestVideoResult> {
  const store = deps?.store ?? new NeonIngestStore();
  const embedder = deps?.embedder ?? new GeminiEmbedder();

  const videoId = normalizeVideoId(input.source);
  const url =
    input.url ??
    ( /^https?:\/\//i.test(input.source.trim())
      ? input.source.trim()
      : `https://www.youtube.com/watch?v=${videoId}`);

  await store.ensureVideo({
    buddyId: input.buddyId,
    videoId,
    url,
    title: input.title,
  });
  await store.setVideoStatus(input.buddyId, videoId, "processing");

  try {
    const transcriptPath = resolveTranscriptPath(input, videoId);
    const transcript = await loadTranscriptFromFile(transcriptPath);
    if (transcript.videoId !== videoId) {
      // Prefer normalized source id; file may omit video_id
      transcript.videoId = videoId;
    }

    const drafts = chunkTranscript(transcript);
    if (drafts.length === 0) {
      throw new Error(`ingestVideo: no chunks produced for ${videoId}`);
    }

    const embedded = await embedChunks(drafts, embedder);
    await store.replaceChunks({
      buddyId: input.buddyId,
      videoId,
      chunks: embedded,
    });
    await store.setVideoStatus(input.buddyId, videoId, "ready");

    return { videoId, chunkCount: embedded.length };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await store.setVideoStatus(input.buddyId, videoId, "failed", message);
    throw e;
  }
}
