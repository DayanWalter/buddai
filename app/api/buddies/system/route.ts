import { connection, NextResponse } from "next/server";
import { getSystemBuddy } from "@/lib/buddies";

export async function GET() {
  // Opt out of Cache Components prerender — Neon fetch must wait for a real request.
  await connection();

  try {
    const buddy = await getSystemBuddy();
    return NextResponse.json(buddy);
  } catch (e) {
    console.error("GET /api/buddies/system:", e);
    const message = e instanceof Error ? e.message : "Failed to load system buddy";
    const status = message.includes("no system buddy") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
