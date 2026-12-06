import { readFile } from "fs/promises";
import { normalizeVideoId } from "@/lib/ingest/normalize";
import type { Transcript, TranscriptSegment } from "@/lib/ingest/types";

type RawSegment = {
  text?: string;
  start?: number;
  duration?: number;
};

type RawJson = {
  video_id?: string;
  language?: string;
  segments?: RawSegment[];
  text?: string;
};

function mapSegments(raw: RawSegment[]): TranscriptSegment[] {
  return raw
    .map((s) => ({
      text: (s.text ?? "").trim(),
      start: Number(s.start ?? 0),
      duration: Number(s.duration ?? 0),
    }))
    .filter((s) => s.text.length > 0);
}

/** MVP: load local JSON from scripts/download-transcripts.py shape. */
export async function loadTranscriptFromFile(path: string): Promise<Transcript> {
  const rawText = await readFile(path, "utf8");

  if (path.toLowerCase().endsWith(".txt")) {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    // .txt fallback: no real timestamps — synthetic segments
    const segments: TranscriptSegment[] = lines.map((text, i) => ({
      text,
      start: i,
      duration: 1,
    }));
    return {
      videoId: normalizeVideoId(path),
      segments,
    };
  }

  const raw = JSON.parse(rawText) as RawJson;
  if (!Array.isArray(raw.segments) || raw.segments.length === 0) {
    if (raw.text?.trim()) {
      return {
        videoId: normalizeVideoId(raw.video_id ?? path),
        language: raw.language,
        segments: [{ text: raw.text.trim(), start: 0, duration: 0 }],
      };
    }
    throw new Error(`loadTranscriptFromFile: no segments in ${path}`);
  }

  return {
    videoId: normalizeVideoId(raw.video_id ?? path),
    language: raw.language,
    segments: mapSegments(raw.segments),
  };
}
