import { NextRequest, NextResponse } from "next/server";
import { getSystemBuddyId } from "@/lib/buddies";
import {
  ChatUpstreamError,
  MAX_CHAT_MESSAGE_LENGTH,
  buildSystemInstruction,
  createBuddyInteraction,
} from "@/lib/chat";
import { sql } from "@/lib/db";
import { embedQuery } from "@/lib/embed";
import { clientIpFromRequest, takeToken } from "@/lib/rate-limit";
import { searchChunks } from "@/lib/search";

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

    const buddyId =
      typeof body.buddyId === "string" && body.buddyId.trim()
        ? body.buddyId.trim()
        : await getSystemBuddyId();

    // Flow step 2 — ALWAYS persist user input before embed/search/Gemini
    const logged = await sql`
      INSERT INTO chat_user_inputs (buddy_id, message, previous_interaction_id)
      VALUES (${buddyId}::uuid, ${message}, ${previousInteractionId ?? null})
      RETURNING id
    `;
    const chatUserInputId = logged[0]?.id;

    // Flow step 3 — retrieve from current question only (top-k = 3)
    const queryEmbedding = await embedQuery(message);
    const hits = await searchChunks({
      buddyId,
      queryEmbedding,
      limit: 3,
    });

    const systemInstruction = buildSystemInstruction(hits);
    const { answer, interactionId, restarted } = await createBuddyInteraction({
      message,
      systemInstruction,
      previousInteractionId,
    });

    if (chatUserInputId != null) {
      await sql`
        UPDATE chat_user_inputs
        SET interaction_id = ${interactionId}
        WHERE id = ${chatUserInputId}
      `;
    }

    return NextResponse.json({
      answer,
      interactionId,
      restarted,
      notice: restarted
        ? "Dein vorheriger Chat ist zu alt, wir fangen neu an."
        : undefined,
      sources: hits.map((h) => ({
        source: h.source_video_id,
        title: h.source_title,
        startMs: h.start_ms,
        endMs: h.end_ms,
        excerpt: h.content.slice(0, 180),
        distance: h.distance,
      })),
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
