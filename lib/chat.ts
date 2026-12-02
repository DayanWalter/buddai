import { GoogleGenAI } from "@google/genai";
import type { ChunkHit } from "@/lib/search";

export const CHAT_MODEL = "gemini-3.5-flash-lite";
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  return new GoogleGenAI({ apiKey });
}

export function buildSystemInstruction(hits: ChunkHit[]): string {
  const context = hits
    .map(
      (h, i) =>
        `[${i + 1}] (${h.source_video_id} @ ${h.start_ms ?? 0}ms)\n${h.content}`,
    )
    .join("\n\n");

  return [
    "You are a buddy in an ongoing conversation.",
    "Answer using ONLY the transcript CONTEXT below (and prior turns for continuity).",
    "If CONTEXT is not enough for a factual claim, say you don't know.",
    "Do not invent facts. Do not use general world knowledge outside CONTEXT.",
    "Keep answers short. Paraphrase; do not dump raw captions.",
    "",
    "CONTEXT:",
    context || "(no matching excerpts)",
  ].join("\n");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as {
    status?: number;
    statusCode?: number;
    cause?: { statusCode?: number; status?: number };
  };
  return e.status ?? e.statusCode ?? e.cause?.statusCode ?? e.cause?.status;
}

function errorMessage(err: unknown): string {
  if (!err || typeof err !== "object") return String(err);
  const e = err as {
    message?: string;
    error?: { message?: string };
    cause?: { message?: string; error?: { message?: string } };
  };
  return (
    e.error?.message ||
    e.cause?.error?.message ||
    e.cause?.message ||
    e.message ||
    String(err)
  );
}

function retryAfterMs(err: unknown, fallbackMs: number): number {
  if (!err || typeof err !== "object") return fallbackMs;
  const headers =
    (err as { headers?: Headers }).headers ??
    (err as { cause?: { headers?: Headers } }).cause?.headers;
  const raw =
    headers && typeof headers.get === "function"
      ? headers.get("retry-after")
      : null;
  if (raw) {
    const sec = Number(raw);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 60_000);
  }
  return fallbackMs;
}

function isTransientGeminiError(err: unknown): boolean {
  const status = errorStatus(err);
  if (status === 503 || status === 429 || status === 500) return true;
  const msg = errorMessage(err).toLowerCase();
  return (
    msg.includes("high demand") ||
    msg.includes("service_unavailable") ||
    msg.includes("resource_exhausted") ||
    msg.includes("try again later") ||
    msg.includes("503") ||
    msg.includes("429")
  );
}

function isExpiredInteractionError(err: unknown): boolean {
  const msg = errorMessage(err).toLowerCase();
  const status = errorStatus(err);
  if (status === 404) return true;
  return (
    msg.includes("not found") ||
    msg.includes("expired") ||
    (msg.includes("previous_interaction") && msg.includes("invalid")) ||
    msg.includes("previous interaction")
  );
}

function extractText(interaction: {
  output_text?: string;
  outputs?: Array<{
    text?: string;
    content?: Array<{ text?: string; type?: string }>;
  }>;
}): string {
  if (interaction.output_text?.trim()) return interaction.output_text.trim();
  const outputs = interaction.outputs;
  if (!Array.isArray(outputs)) return "";
  const parts: string[] = [];
  for (const o of outputs) {
    if (typeof o.text === "string") parts.push(o.text);
    if (Array.isArray(o.content)) {
      for (const c of o.content) {
        if (typeof c.text === "string") parts.push(c.text);
      }
    }
  }
  return parts.join("\n").trim();
}

export type InteractionResult = {
  answer: string;
  interactionId: string;
  restarted: boolean;
};

export class ChatUpstreamError extends Error {
  status: number;
  retryAfterSec?: number;

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message);
    this.name = "ChatUpstreamError";
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

async function createWithRetry(
  create: (previous?: string) => Promise<{
    answer: string;
    interactionId: string;
  }>,
  previous?: string,
): Promise<{ answer: string; interactionId: string }> {
  const maxAttempts = 4;
  let delayMs = 2000;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await create(previous);
    } catch (err) {
      lastErr = err;
      if (!isTransientGeminiError(err) || attempt === maxAttempts) break;
      const wait = retryAfterMs(err, delayMs);
      console.warn(
        `createBuddyInteraction: transient Gemini error (attempt ${attempt}/${maxAttempts}), retry in ${wait}ms`,
      );
      await sleep(wait);
      delayMs = Math.min(Math.max(wait * 1.5, delayMs * 2), 45_000);
    }
  }

  const status = errorStatus(lastErr) ?? 503;
  const retryAfterSec = Math.ceil(retryAfterMs(lastErr, 30_000) / 1000);
  throw new ChatUpstreamError(
    "Buddy is busy right now (Gemini high demand). Please try again in a moment.",
    status === 429 ? 429 : 503,
    retryAfterSec,
  );
}

export async function createBuddyInteraction(opts: {
  message: string;
  systemInstruction: string;
  previousInteractionId?: string;
}): Promise<InteractionResult> {
  const ai = getClient();

  const create = async (previous?: string) => {
    const interaction = await ai.interactions.create({
      model: CHAT_MODEL,
      input: opts.message,
      system_instruction: opts.systemInstruction,
      previous_interaction_id: previous,
      store: true,
    });
    return {
      answer: extractText(interaction),
      interactionId: String(interaction.id),
    };
  };

  if (!opts.previousInteractionId) {
    const first = await createWithRetry(create, undefined);
    return { ...first, restarted: false };
  }

  try {
    const cont = await createWithRetry(create, opts.previousInteractionId);
    return { ...cont, restarted: false };
  } catch (err) {
    if (err instanceof ChatUpstreamError) throw err;
    if (!isExpiredInteractionError(err)) throw err;
    // Soft-restart: omit previous_interaction_id (plan 1.4)
    const fresh = await createWithRetry(create, undefined);
    return { ...fresh, restarted: true };
  }
}
