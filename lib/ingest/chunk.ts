import type { ChunkDraft, Transcript, TranscriptSegment } from "@/lib/ingest/types";

function segmentEndMs(seg: TranscriptSegment): number {
  return Math.round((seg.start + seg.duration) * 1000);
}

function segmentStartMs(seg: TranscriptSegment): number {
  return Math.round(seg.start * 1000);
}

/**
 * Group short caption lines into overlapping windows (~600 chars, ~80 overlap).
 * Do not embed one 3s segment alone when neighbors fit the window.
 */
export function chunkTranscript(
  t: Transcript,
  targetChars = 600,
  overlapChars = 80,
): ChunkDraft[] {
  const drafts: Omit<ChunkDraft, "chunkIndex">[] = [];
  let buf: TranscriptSegment[] = [];
  let chars = 0;

  const flush = (keepOverlap: boolean) => {
    if (buf.length === 0) return;
    const content = buf.map((s) => s.text).join(" ").trim();
    if (!content) {
      buf = [];
      chars = 0;
      return;
    }
    drafts.push({
      content,
      startMs: segmentStartMs(buf[0]),
      endMs: segmentEndMs(buf[buf.length - 1]),
    });

    if (!keepOverlap || overlapChars <= 0) {
      buf = [];
      chars = 0;
      return;
    }

    const next: TranscriptSegment[] = [];
    let nextChars = 0;
    for (let i = buf.length - 1; i >= 0; i--) {
      const seg = buf[i];
      const add = seg.text.length + (next.length ? 1 : 0);
      if (next.length && nextChars + add > overlapChars) break;
      next.unshift(seg);
      nextChars += add;
    }
    buf = next;
    chars = nextChars;
  };

  for (const seg of t.segments) {
    const add = seg.text.length + (buf.length ? 1 : 0);
    if (chars + add > targetChars && buf.length) {
      flush(true);
    }
    buf.push(seg);
    chars += add;
  }
  flush(false);

  return drafts.map((c, i) => ({ ...c, chunkIndex: i }));
}
