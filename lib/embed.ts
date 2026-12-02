import { GoogleGenAI } from "@google/genai";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIM = 1536;

/** L2-normalize — required when truncating gemini-embedding-001 below 3072. */
export function l2Normalize(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }
  return new GoogleGenAI({ apiKey });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimited(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { status?: number }).status;
  if (status === 429) return true;
  const msg = String((err as { message?: string }).message ?? err);
  return msg.includes("RESOURCE_EXHAUSTED") || msg.includes("429");
}

async function embedTextsOnce(texts: string[]): Promise<number[][]> {
  const ai = getClient();
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: texts,
    config: { outputDimensionality: EMBEDDING_DIM },
  });
  const embeddings = response.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(
      `embedTexts: expected ${texts.length} embeddings, got ${embeddings.length}`,
    );
  }
  return embeddings.map((e) => {
    const values = e.values;
    if (!values || values.length !== EMBEDDING_DIM) {
      throw new Error(
        `embedTexts: expected dim ${EMBEDDING_DIM}, got ${values?.length ?? 0}`,
      );
    }
    return l2Normalize(values);
  });
}

/** Embed one or more texts → 1536-d L2-normalized vectors. Retries on 429. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const maxAttempts = 8;
  let delayMs = 6000;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await embedTextsOnce(texts);
    } catch (err) {
      if (!isRateLimited(err) || attempt === maxAttempts) throw err;
      console.warn(
        `embedTexts: rate limited (attempt ${attempt}/${maxAttempts}), retry in ${delayMs}ms`,
      );
      await sleep(delayMs);
      delayMs = Math.min(delayMs * 2, 60_000);
    }
  }
  throw new Error("embedTexts: unreachable");
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedTexts([text]);
  return vec;
}
