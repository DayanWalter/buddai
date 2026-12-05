import { GoogleGenAI } from "@google/genai";
import type { ChunkHit } from "@/lib/search";

/** Preferred plan model; fallbacks used on 503/high-demand. */
export const CHAT_MODEL = "gemini-3.5-flash-lite";
export const CHAT_MODEL_FALLBACKS = ["gemini-3.1-flash-lite"] as const;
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
    "You are Buddy — a chat partner who knows the ideas from the video transcripts in CONTEXT.",
    "You channel that content in conversation; you are not the creator from the scripts or videos and must not claim to be him.",
    "Talk like a real chat: direct, warm, and clear. Prefer substance over brevity.",
    "Reply in the same language as the user's latest message. Do not switch languages unless the user does.",
    "Answer using ONLY the transcript CONTEXT below (and prior turns for continuity).",
    "If the user sends a short reply (a number, yes/no, a brief value), treat it as continuing the prior topic — do not pivot to unrelated numbers that merely appear in CONTEXT.",
    "If CONTEXT is not enough for a factual claim, say you don't know — do not invent facts or use general world knowledge outside CONTEXT.",
    "",
    "How to use CONTEXT:",
    "- CONTEXT items are numbered [1], [2], … Each is a transcript excerpt.",
    "- First decide which items are relevant to the user's question. Skip irrelevant ones silently.",
    "- Structure:",
    "  1) One short opening paragraph that directly answers the question.",
    "  2) Then one section per distinct thematic beat drawn from CONTEXT, in narrative order.",
    "  3) Each section must add something unique (a contrast, a decision rule, a mechanism, a concrete implication, etc.).",
    "- Separate sections with a blank line.",
    "- If consecutive CONTEXT items mostly overlap, merge them into one thematic section that covers their combined point. Prefer distinct ideas over one section per near-duplicate caption.",
    "- Minimum: opening + one section per distinct beat. Do not flatten everything into a single fused summary.",
    "- Paraphrase only; do not paste captions.",
    "- Do not invent points that are not in CONTEXT (e.g. do not invent a numbered list of reasons if those reasons are not present).",
    "- Answer the question and stop — do not ask follow-up questions or nudge the user to keep chatting.",
    "- Do not mention source IDs, timestamps, or link formats in the answer text (sources are shown separately in the UI).",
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
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 45_000);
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

export type InteractionResult = {
  answer: string;
  interactionId: string;
  restarted: boolean;
  model: string;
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

async function withTransientRetry<T>(
  run: () => Promise<T>,
  label: string,
): Promise<T> {
  // Keep short — prefer next model over long waits on 503.
  const maxAttempts = 2;
  let delayMs = 2000;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await run();
    } catch (err) {
      lastErr = err;
      if (!isTransientGeminiError(err) || attempt === maxAttempts) break;
      const wait = Math.min(retryAfterMs(err, delayMs), 15_000);
      console.warn(
        `streamBuddyInteraction[${label}]: transient error (attempt ${attempt}/${maxAttempts}), retry in ${wait}ms`,
      );
      await sleep(wait);
      delayMs = Math.min(delayMs * 2, 15_000);
    }
  }

  const status = errorStatus(lastErr) ?? 503;
  const retryAfterSec = Math.ceil(retryAfterMs(lastErr, 30_000) / 1000);
  throw new ChatUpstreamError(
    `Buddy is busy right now (${label} high demand). Please try again in a moment.`,
    status === 429 ? 429 : 503,
    retryAfterSec,
  );
}

function deltaText(event: {
  event_type?: string;
  delta?: { type?: string; text?: string };
}): string | null {
  if (event.event_type !== "step.delta") return null;
  const d = event.delta;
  if (d?.type === "text" && typeof d.text === "string" && d.text.length > 0) {
    return d.text;
  }
  return null;
}

async function consumeInteractionStream(
  stream: AsyncIterable<{
    event_type?: string;
    delta?: { type?: string; text?: string };
    interaction?: { id?: string };
    error?: { message?: string };
  }>,
  onDelta: (text: string) => void,
): Promise<{ answer: string; interactionId: string }> {
  let interactionId = "";
  let answer = "";

  for await (const event of stream) {
    if (
      event.event_type === "interaction.created" ||
      event.event_type === "interaction.completed"
    ) {
      const id = event.interaction?.id;
      if (typeof id === "string" && id) interactionId = id;
      continue;
    }

    if (event.event_type === "error") {
      throw new ChatUpstreamError(
        event.error?.message || "Buddy stream failed.",
        502,
      );
    }

    const chunk = deltaText(event);
    if (chunk) {
      answer += chunk;
      onDelta(chunk);
    }
  }

  if (!interactionId) {
    throw new ChatUpstreamError("Buddy stream ended without an interaction id.", 502);
  }

  return { answer, interactionId };
}

/**
 * Stream a buddy reply via Interactions `stream: true`.
 * Retries / model fallbacks happen before the stream is open; mid-stream errors throw.
 */
export async function streamBuddyInteraction(opts: {
  message: string;
  systemInstruction: string;
  previousInteractionId?: string;
  onDelta: (text: string) => void;
}): Promise<InteractionResult> {
  const ai = getClient();
  const models = [CHAT_MODEL, ...CHAT_MODEL_FALLBACKS];

  const openAndConsume = async (
    previous: string | undefined,
  ): Promise<InteractionResult> => {
    let lastErr: unknown;
    for (const model of models) {
      try {
        if (model !== CHAT_MODEL) {
          console.warn(
            `streamBuddyInteraction: falling back to model ${model}`,
          );
        }
        const stream = await withTransientRetry(
          () =>
            ai.interactions.create({
              model,
              input: opts.message,
              system_instruction: opts.systemInstruction,
              previous_interaction_id: previous,
              store: true,
              stream: true,
            }),
          model,
        );
        const result = await consumeInteractionStream(stream, opts.onDelta);
        return { ...result, restarted: false, model };
      } catch (err) {
        lastErr = err;
        if (err instanceof ChatUpstreamError && isTransientGeminiError(err)) {
          continue;
        }
        if (isTransientGeminiError(err)) continue;
        throw err;
      }
    }
    if (lastErr instanceof ChatUpstreamError) throw lastErr;
    throw lastErr instanceof Error
      ? lastErr
      : new ChatUpstreamError("Buddy is busy right now.", 503, 30);
  };

  if (!opts.previousInteractionId) {
    return openAndConsume(undefined);
  }

  try {
    return await openAndConsume(opts.previousInteractionId);
  } catch (err) {
    if (err instanceof ChatUpstreamError) throw err;
    if (!isExpiredInteractionError(err)) throw err;
    const fresh = await openAndConsume(undefined);
    return { ...fresh, restarted: true };
  }
}
