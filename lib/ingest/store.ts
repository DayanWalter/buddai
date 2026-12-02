import { sql } from "@/lib/db";
import type { EmbeddedChunk, IngestStore } from "@/lib/ingest/types";

/** Neon-backed ingest store — writes videos + chunks; replaces chunks on re-ingest. */
export class NeonIngestStore implements IngestStore {
  async ensureVideo(meta: {
    buddyId: string;
    videoId: string;
    url?: string;
    title?: string;
  }): Promise<{ id: string }> {
    const url =
      meta.url ?? `https://www.youtube.com/watch?v=${meta.videoId}`;

    const rows = await sql`
      INSERT INTO videos (buddy_id, url, video_id, title, status)
      VALUES (
        ${meta.buddyId}::uuid,
        ${url},
        ${meta.videoId},
        ${meta.title ?? null},
        'pending'
      )
      ON CONFLICT (buddy_id, video_id) DO UPDATE SET
        url = EXCLUDED.url,
        title = COALESCE(EXCLUDED.title, videos.title)
      RETURNING id
    `;
    return { id: rows[0].id as string };
  }

  async setVideoStatus(
    buddyId: string,
    videoId: string,
    status: "processing" | "ready" | "failed",
    error?: string,
  ): Promise<void> {
    const processedAt = status === "ready" || status === "failed";
    await sql`
      UPDATE videos
      SET
        status = ${status},
        error = ${error ?? null},
        processed_at = CASE WHEN ${processedAt} THEN now() ELSE processed_at END
      WHERE buddy_id = ${buddyId}::uuid
        AND video_id = ${videoId}
    `;
  }

  async replaceChunks(input: {
    buddyId: string;
    videoId: string;
    chunks: EmbeddedChunk[];
  }): Promise<void> {
    const videoRows = await sql`
      SELECT id FROM videos
      WHERE buddy_id = ${input.buddyId}::uuid
        AND video_id = ${input.videoId}
      LIMIT 1
    `;
    if (videoRows.length === 0) {
      throw new Error(
        `replaceChunks: video ${input.videoId} not found for buddy ${input.buddyId}`,
      );
    }
    const videoUuid = videoRows[0].id as string;

    await sql`DELETE FROM chunks WHERE video_id = ${videoUuid}::uuid`;

    for (const chunk of input.chunks) {
      const embedding = JSON.stringify(chunk.embedding);
      await sql`
        INSERT INTO chunks (video_id, content, embedding, start_ms, end_ms, chunk_index)
        VALUES (
          ${videoUuid}::uuid,
          ${chunk.content},
          ${embedding}::vector,
          ${chunk.startMs},
          ${chunk.endMs},
          ${chunk.chunkIndex}
        )
      `;
    }
  }
}
