import { NextResponse } from "next/server";
import { getSystemBuddy } from "@/lib/buddies";

export const runtime = "nodejs";

export async function GET() {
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
