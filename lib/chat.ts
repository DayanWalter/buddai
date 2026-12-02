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

function isExpiredInteractionError(err: unknown): boolean {
  const msg = String(
    err && typeof err === "object" && "message" in err
      ? (err as { message?: string }).message
      : err,
  ).toLowerCase();
  const status =
    err && typeof err === "object" && "status" in err
      ? Number((err as { status?: number }).status)
      : undefined;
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
    const first = await create(undefined);
    return { ...first, restarted: false };
  }

  try {
    const cont = await create(opts.previousInteractionId);
    return { ...cont, restarted: false };
  } catch (err) {
    if (!isExpiredInteractionError(err)) throw err;
    // Soft-restart: omit previous_interaction_id (plan 1.4)
    const fresh = await create(undefined);
    return { ...fresh, restarted: true };
  }
}
