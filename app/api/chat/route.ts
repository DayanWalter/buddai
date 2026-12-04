import { NextRequest, NextResponse } from "next/server";
import { getSystemBuddyId } from "@/lib/buddies";
import {
  CHAT_MODEL,
  CHAT_MODEL_FALLBACKS,
  ChatUpstreamError,
  MAX_CHAT_MESSAGE_LENGTH,
  buildSystemInstruction,
  streamBuddyInteraction,
} from "@/lib/chat";
import { sql } from "@/lib/db";
import { embedQuery } from "@/lib/embed";
import { clientIpFromRequest, takeToken } from "@/lib/rate-limit";
import {
  buildRetrievalEmbedText,
  getChunksByIds,
  isShortFollowUp,
  searchChunks,
  type ChunkHit,
} from "@/lib/search";

/** Dev-visible Gemini request dump — never logs API keys / secrets. */
function logGeminiPayload(opts: {
  model: string;
  message: string;
  systemInstruction: string;
  hits: ChunkHit[];
  previousInteractionId?: string;
  buddyId: string;
  retrievalMode: "reuse" | "search";
  embedText?: string;
}) {
  const chunks = opts.hits.map((h, i) => ({
    rank: i + 1,
    id: h.id,
    source_video_id: h.source_video_id,
    source_title: h.source_title,
    start_ms: h.start_ms,
    end_ms: h.end_ms,
    chunk_index: h.chunk_index,
    distance: h.distance,
    content: h.content,
  }));

  const payload = {
    // Mirrors interactions.create fields (minus secrets)
    model: opts.model,
    model_fallbacks: [...CHAT_MODEL_FALLBACKS],
    store: true,
    previous_interaction_id: opts.previousInteractionId ?? null,
    input: opts.message,
    system_instruction: opts.systemInstruction,
    retrieval_mode: opts.retrievalMode,
    embed_text: opts.embedText ?? null,
    // RAG context that went into system_instruction
    retrieved_chunks: chunks,
    buddyId: opts.buddyId,
  };

  console.log("\n========== GEMINI CHAT PAYLOAD (no secrets) ==========");
  console.log(JSON.stringify(payload, null, 2));
  console.log("========== END GEMINI CHAT PAYLOAD ==========\n");
}

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function POST(req: NextRequest) {
  try {
    const ip = clientIpFromRequest(req.headers);
    const rate = takeToken(`chat:${ip}`, { limit: 10, windowMs: 60_000 });
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many messages. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSec) },
        },
      );
    }

    const body = await req.json();
    const message = String(body.message ?? "").trim();
    const priorUserMessage =
      typeof body.priorUserMessage === "string" && body.priorUserMessage.trim()
        ? body.priorUserMessage.trim()
        : undefined;
    const priorAssistantMessage =
      typeof body.priorAssistantMessage === "string" &&
      body.priorAssistantMessage.trim()
        ? body.priorAssistantMessage.trim()
        : undefined;
    const priorChunkIds = Array.isArray(body.priorChunkIds)
      ? body.priorChunkIds
          .map((id: unknown) => Number(id))
          .filter((id: number) => Number.isInteger(id) && id > 0)
          .slice(0, 5)
      : [];
    const previousInteractionId =
      typeof body.previousInteractionId === "string" &&
      body.previousInteractionId.trim()
        ? body.previousInteractionId.trim()
        : undefined;

    if (!message) {
      return NextResponse.json({ error: "message required" }, { status: 400 });
    }
    if (message.length > MAX_CHAT_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `message too long (max ${MAX_CHAT_MESSAGE_LENGTH})` },
        { status: 400 },
      );
    }
    if (
      priorUserMessage != null &&
      priorUserMessage.length > MAX_CHAT_MESSAGE_LENGTH
    ) {
      return NextResponse.json(
        { error: `priorUserMessage too long (max ${MAX_CHAT_MESSAGE_LENGTH})` },
        { status: 400 },
      );
    }
    if (
      priorAssistantMessage != null &&
      priorAssistantMessage.length > MAX_CHAT_MESSAGE_LENGTH
    ) {
      return NextResponse.json(
        {
          error: `priorAssistantMessage too long (max ${MAX_CHAT_MESSAGE_LENGTH})`,
        },
        { status: 400 },
      );
    }

    const buddyId =
      typeof body.buddyId === "string" && body.buddyId.trim()
        ? body.buddyId.trim()
        : await getSystemBuddyId();

    // Flow step 2 — ALWAYS persist latest user input only (analytics)
    const logged = await sql`
      INSERT INTO chat_user_inputs (buddy_id, message, previous_interaction_id)
      VALUES (${buddyId}::uuid, ${message}, ${previousInteractionId ?? null})
      RETURNING id
    `;
    const chatUserInputId = logged[0]?.id;

    // Flow step 3 — short follow-ups reuse prior chunks; else search with chat context
    let hits: ChunkHit[] = [];
    let retrievalMode: "reuse" | "search" = "search";
    let embedText: string | undefined;

    if (isShortFollowUp(message) && priorChunkIds.length > 0) {
      hits = await getChunksByIds({ buddyId, chunkIds: priorChunkIds });
      if (hits.length > 0) {
        retrievalMode = "reuse";
      }
    }

    if (retrievalMode === "search") {
      embedText = buildRetrievalEmbedText({
        message,
        priorUserMessage,
        priorAssistantMessage,
      });
      const queryEmbedding = await embedQuery(embedText);
      hits = await searchChunks({
        buddyId,
        queryEmbedding,
        limit: 5,
      });
    }

    const systemInstruction = buildSystemInstruction(hits);

    logGeminiPayload({
      model: CHAT_MODEL,
      message,
      systemInstruction,
      hits,
      previousInteractionId,
      buddyId,
      retrievalMode,
      embedText,
    });

    const sources = hits.map((h) => ({
      chunkId: h.id,
      source: h.source_video_id,
      title: h.source_title,
      startMs: h.start_ms,
      endMs: h.end_ms,
      excerpt: h.content.slice(0, 180),
      distance: h.distance,
    }));

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(sseEvent(event, data)));
        };

        try {
          send("sources", { sources });

          const { interactionId, restarted } = await streamBuddyInteraction({
            message,
            systemInstruction,
            previousInteractionId,
            onDelta: (text) => send("delta", { text }),
          });

          if (chatUserInputId != null) {
            await sql`
              UPDATE chat_user_inputs
              SET interaction_id = ${interactionId}
              WHERE id = ${chatUserInputId}
            `;
          }

          send("done", {
            interactionId,
            restarted,
            notice: restarted
              ? "Dein vorheriger Chat ist zu alt, wir fangen neu an."
              : undefined,
          });
        } catch (e) {
          console.error("Chat SSE stream error:", e);
          const msg =
            e instanceof ChatUpstreamError
              ? e.message
              : "Failed to generate response";
          send("error", { error: msg });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (e) {
    console.error("Chat API error:", e);
    if (e instanceof ChatUpstreamError) {
      return NextResponse.json(
        { error: e.message },
        {
          status: e.status,
          headers: e.retryAfterSec
            ? { "Retry-After": String(e.retryAfterSec) }
            : undefined,
        },
      );
    }
    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }
}
