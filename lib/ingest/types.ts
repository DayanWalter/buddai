export type TranscriptSegment = {
  text: string;
  start: number; // seconds
  duration: number; // seconds
};

export type Transcript = {
  videoId: string;
  language?: string;
  segments: TranscriptSegment[];
};

export type ChunkDraft = {
  content: string;
  startMs: number;
  endMs: number;
  chunkIndex: number;
};

export type EmbeddedChunk = ChunkDraft & {
  embedding: number[];
};

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

export type VideoStatus = "pending" | "processing" | "ready" | "failed";

export interface IngestStore {
  ensureVideo(meta: {
    buddyId: string;
    videoId: string;
    url?: string;
    title?: string;
  }): Promise<{ id: string }>;
  setVideoStatus(
    buddyId: string,
    videoId: string,
    status: "processing" | "ready" | "failed",
    error?: string,
  ): Promise<void>;
  replaceChunks(input: {
    buddyId: string;
    videoId: string;
    chunks: EmbeddedChunk[];
  }): Promise<void>;
}

export type IngestVideoInput = {
  buddyId: string;
  source: string; // YouTube URL/ID or path to local transcript JSON/TXT
  url?: string;
  title?: string;
  transcriptPath?: string;
};
