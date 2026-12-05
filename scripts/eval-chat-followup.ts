/**
 * Live multi-turn chat smoke: sales → explain closer/manager → why is that?
 * Asserts third turn stays on manager/closer (reuse), not discovery script.
 *
 *   bun run scripts/eval-chat-followup.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

type Source = { chunkId?: number; source?: string; title?: string; startMs?: number };

async function chatTurn(opts: {
  message: string;
  priorUserMessage?: string;
  priorChunkIds?: number[];
}): Promise<{ answer: string; sources: Source[]; reuseHint: string }> {
  const res = await fetch("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: opts.message,
      priorUserMessage: opts.priorUserMessage,
      priorChunkIds: opts.priorChunkIds,
    }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`chat HTTP ${res.status}`);
  }

  let answer = "";
  let sources: Source[] = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    for (const block of parts) {
      const lines = block.split("\n");
      let event = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      const payload = JSON.parse(data);
      if (event === "sources" && Array.isArray(payload.sources)) {
        sources = payload.sources;
      }
      if (event === "delta" && typeof payload.text === "string") {
        answer += payload.text;
      }
      if (event === "error") {
        throw new Error(payload.error ?? "stream error");
      }
    }
  }
  return { answer, sources, reuseHint: "" };
}

async function main() {
  const t1 = await chatTurn({
    message: "What do you think about sales reps?",
  });
  console.log("T1 sources", t1.sources.length, "answer chars", t1.answer.length);

  const t2 = await chatTurn({
    message:
      "Explain this sentence more detailed: On the structural side, a common issue in companies is promoting the best closer to a sales manager role.",
    priorUserMessage: "What do you think about sales reps?",
    priorChunkIds: t1.sources
      .map((s) => s.chunkId)
      .filter((id): id is number => typeof id === "number"),
  });
  console.log("T2 sources", t2.sources.length);
  const t2blob = (
    t2.answer +
    " " +
    t2.sources.map((s) => s.title).join(" ")
  ).toLowerCase();
  if (!/manager|closer|promot/.test(t2.answer.toLowerCase())) {
    console.warn("T2 answer weak on manager/closer — continuing anyway");
  }

  const explainMsg =
    "Explain this sentence more detailed: On the structural side, a common issue in companies is promoting the best closer to a sales manager role.";
  const t3 = await chatTurn({
    message: "What do you think, why is that?",
    priorUserMessage: explainMsg,
    // Reuse T2 sources — the sentence being asked about
    priorChunkIds: t2.sources
      .map((s) => s.chunkId)
      .filter((id): id is number => typeof id === "number"),
  });

  const a3 = t3.answer.toLowerCase();
  const drift =
    a3.includes("netflix") ||
    a3.includes("pain cycle") ||
    a3.includes("why is that important to you");
  const onTopic =
    /manager|closer|promot|churn|skill|founder|sell/.test(a3);

  console.log("\n======== T3 ANSWER ========\n" + t3.answer + "\n");
  console.log("T3 sources startMs", t3.sources.map((s) => s.startMs));
  console.log({ drift, onTopic, sourceCount: t3.sources.length });

  if (drift || !onTopic) {
    console.error("FAIL: follow-up drifted or off-topic");
    process.exit(1);
  }
  console.log("PASS: follow-up stayed on closer→manager topic");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
