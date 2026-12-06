/**
 * Retrieval eval harness — ≥30 cases, no full chat required.
 *
 *   bun run eval:retrieval
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { writeFile } from "fs/promises";
import { getSystemBuddyId } from "../lib/buddies";
import { embedQuery } from "../lib/embed";
import {
  buildRetrievalEmbedText,
  getChunksByIds,
  isContinuingFollowUp,
  retrieveContextChunks,
  type ChunkHit,
} from "../lib/search";

type Case = {
  id: string;
  message: string;
  priorUserMessage?: string;
  priorChunkIds?: number[];
  /** At least one hit content must match (case-insensitive). */
  expectAny?: string[];
  /** Preferred video id if known. */
  expectVideo?: string;
  /** Expect reuse mode (continuing follow-up with prior ids). */
  expectReuse?: boolean;
  /** Expect empty / very weak — best distance above this fails if hits present? optional */
  note?: string;
};

const CASES: Case[] = [
  // Known good singles
  {
    id: "speed-value",
    message: "What do you mean by speed as a company value?",
    expectAny: ["speed"],
    expectVideo: "rRI0iH-cpjg",
  },
  {
    id: "bottleneck",
    message: "How do I find the bottleneck in my business?",
    expectAny: ["bottleneck", "constraint", "theory of constraints"],
    expectVideo: "oUmxbNB6BH0",
  },
  {
    id: "sell-rich",
    message: "Why should I sell to rich people first?",
    expectAny: ["rich", "wealthy", "premium", "poor"],
    expectVideo: "KhFlD54nQrY",
  },
  {
    id: "saas",
    message: "What do you think about SaaS companies?",
    expectAny: ["saas", "software as a service"],
    expectVideo: "pwZJcLZc3_Y",
  },
  {
    id: "sales-reps",
    message: "What do you think about sales reps?",
    expectAny: ["sales", "listen", "close", "rep", "rapport"],
  },
  // More corpus coverage
  {
    id: "pricing",
    message: "How should I think about pricing my offer?",
    expectAny: ["price", "pricing", "charge", "money"],
  },
  {
    id: "leads",
    message: "How do I get more leads?",
    expectAny: ["lead", "leads", "traffic", "advertis", "market"],
  },
  {
    id: "hiring",
    message: "How do I hire better people?",
    expectAny: ["hire", "hiring", "talent", "people", "team"],
  },
  {
    id: "offer",
    message: "What makes a grand slam offer?",
    expectAny: ["offer", "value", "grand"],
  },
  {
    id: "closing",
    message: "How do I close more sales?",
    expectAny: ["close", "closing", "sale", "ask"],
  },
  {
    id: "objections",
    message: "How do I handle price objections?",
    expectAny: ["objection", "price", "cost", "expensive"],
  },
  {
    id: "ltv",
    message: "What is LTV and why does it matter?",
    expectAny: ["ltv", "lifetime", "value", "customer"],
  },
  {
    id: "cac",
    message: "How do CAC and LTV relate?",
    expectAny: ["cac", "ltv", "acquire", "acquisition", "cost", "customer", "lifetime"],
  },
  {
    id: "content",
    message: "Should I post content every day?",
    expectAny: ["content", "post", "video", "daily"],
  },
  {
    id: "niche",
    message: "How do I pick a niche?",
    expectAny: ["niche", "market", "avatar", "customer"],
  },
  {
    id: "advertising",
    message: "When should I start running ads?",
    expectAny: ["ad", "ads", "advertis", "media", "spend"],
  },
  {
    id: "outreach",
    message: "How does cold outreach work?",
    expectAny: ["outreach", "cold", "email", "call", "dm"],
  },
  {
    id: "productize",
    message: "How do I productize a service business?",
    expectAny: ["product", "service", "productiz", "offer"],
  },
  {
    id: "constraints-again",
    message: "Explain the theory of constraints for entrepreneurs",
    expectAny: ["constraint", "bottleneck"],
  },
  {
    id: "millionaire-blueprint",
    message: "If I wanted to become a millionaire what should I do first?",
    expectAny: ["million", "money", "business", "skill"],
  },
  {
    id: "ai-rich",
    message: "How do I get rich in the AI revolution?",
    expectAny: ["ai", "artificial", "software", "model"],
    expectVideo: "KYqEK_T_5M4",
  },
  {
    id: "broke",
    message: "I'm tired of being broke — what should I change?",
    expectAny: ["broke", "money", "income", "work", "skill"],
  },
  {
    id: "meaning-money",
    message: "What happens when you get so rich money loses meaning?",
    expectAny: ["rich", "money", "meaning", "wealth"],
  },
  {
    id: "sales-training",
    message: "What are the fundamentals of a good sales process?",
    expectAny: ["sales", "process", "close", "ask", "listen"],
  },
  {
    id: "decision-speed",
    message: "Why does the business move at the speed of the slowest decision maker?",
    expectAny: ["decision", "speed", "slow"],
  },
  {
    id: "demand-constrained",
    message: "How do I know if I am demand constrained?",
    expectAny: ["demand", "constraint", "lead", "customer", "supply"],
  },
  {
    id: "work-ethic-speed",
    message: "How does speed relate to work ethic?",
    expectAny: ["speed", "work", "ethic", "effort", "volume"],
  },
  {
    id: "talent-speed",
    message: "Why does speed force you to hire smart people?",
    expectAny: ["speed", "talent", "smart", "hire"],
  },
  // Follow-ups (anaphora)
  {
    id: "followup-why-is-that",
    message: "What do you think, why is that?",
    priorUserMessage:
      "Explain this sentence more detailed: promoting the best closer to a sales manager role",
    priorChunkIds: [], // filled at runtime from a seed search
    expectReuse: true,
    expectAny: ["manager", "closer", "promot", "churn", "skill"],
    note: "Must NOT drift to 'why is that important to you' discovery script",
  },
  {
    id: "followup-tell-me-more",
    message: "Tell me more",
    priorUserMessage: "What do you mean by speed as a company value?",
    expectReuse: true,
    expectAny: ["speed"],
  },
  {
    id: "followup-explain-that",
    message: "Can you explain that?",
    priorUserMessage: "Why should I sell to rich people first?",
    expectReuse: true,
    expectAny: ["rich", "wealthy", "premium", "poor", "middle"],
  },
  {
    id: "followup-yes",
    message: "yes",
    priorUserMessage: "How do I find the bottleneck in my business?",
    expectReuse: true,
    expectAny: ["bottleneck", "constraint"],
  },
  {
    id: "followup-why-so",
    message: "Why so?",
    priorUserMessage: "What do you think about SaaS companies?",
    expectReuse: true,
    expectAny: ["saas", "software", "skill", "competition", "ai"],
  },
  // Topic switch should NOT reuse
  {
    id: "topic-switch",
    message: "What do you think about SaaS companies?",
    priorUserMessage: "What do you mean by speed as a company value?",
    expectReuse: false,
    expectAny: ["saas", "software as a service"],
  },
  // More adversarial / corpus
  {
    id: "followup-go-on",
    message: "Go on",
    priorUserMessage: "How do I close more sales?",
    expectReuse: true,
    expectAny: ["close", "sale", "ask", "listen"],
  },
  {
    id: "followup-what-about-that",
    message: "What about that?",
    priorUserMessage: "How do I handle price objections?",
    expectReuse: true,
    expectAny: ["price", "objection", "expensive", "cost"],
  },
  {
    id: "new-topic-with-why",
    message: "Why do rich people buy premium offers?",
    priorUserMessage: "How do I close more sales?",
    expectReuse: false,
    expectAny: ["rich", "premium", "wealthy", "price", "offer", "poor"],
  },
  {
    id: "explain-sentence-search",
    message:
      "Explain this sentence more detailed: promoting the best closer to a sales manager role",
    expectReuse: false,
    expectAny: ["manager", "closer", "promot", "skill"],
    expectVideo: "JE2_7elAcxM",
  },
  {
    id: "unit-economics",
    message: "What are strong unit economics in a franchise?",
    expectAny: ["unit", "economic", "franchise", "model"],
  },
  {
    id: "network-effect",
    message: "Why are marketplaces hard but valuable?",
    expectAny: ["marketplace", "network", "capital", "skill"],
  },
  {
    id: "volume-negates-luck",
    message: "What does volume negates luck mean for work ethic?",
    expectAny: ["volume", "luck", "effort", "speed", "work"],
  },
  {
    id: "first-beats-better",
    message: "Why does shipping first beat being better?",
    expectAny: ["first", "ship", "better", "switch", "speed"],
  },
  {
    id: "decentralize-decisions",
    message: "How does speed help decentralize decisions?",
    expectAny: ["decision", "speed", "decentral", "faster"],
  },
  {
    id: "four-step-framework",
    message: "What is the four-step framework to grow any business?",
    expectAny: ["step", "framework", "constraint", "grow", "bottleneck", "de constrain", "deconstrain"],
  },
];

/** Quick unit checks for follow-up classifier (no network). */
function assertFollowUpClassifier() {
  const shouldContinue = [
    "What do you think, why is that?",
    "why is that?",
    "Tell me more",
    "Can you explain that?",
    "Go on",
    "yes",
    "Why so?",
    "What about that?",
  ];
  const shouldSearch = [
    "Why do rich people buy premium offers?",
    "Explain this sentence more detailed: promoting the best closer to a sales manager role",
    "What do you think about SaaS companies?",
    "How do I find the bottleneck in my business?",
  ];
  for (const m of shouldContinue) {
    if (!isContinuingFollowUp(m)) {
      throw new Error(`expected continuing: ${m}`);
    }
  }
  for (const m of shouldSearch) {
    if (isContinuingFollowUp(m)) {
      throw new Error(`expected search (not continuing): ${m}`);
    }
  }
  console.log(`classifier unit checks OK (${shouldContinue.length}+${shouldSearch.length})`);
}

function hitBlob(hits: ChunkHit[]): string {
  return hits.map((h) => h.content).join("\n").toLowerCase();
}

function passExpectAny(hits: ChunkHit[], expectAny?: string[]): boolean {
  if (!expectAny?.length) return true;
  const blob = hitBlob(hits);
  return expectAny.some((t) => blob.includes(t.toLowerCase()));
}

function passExpectVideo(hits: ChunkHit[], expectVideo?: string): boolean {
  if (!expectVideo) return true;
  return hits.some((h) => h.source_video_id === expectVideo);
}

async function seedPriorChunks(
  buddyId: string,
  priorUserMessage: string,
): Promise<number[]> {
  const emb = await embedQuery(priorUserMessage);
  const hits = await retrieveContextChunks({
    buddyId,
    queryEmbedding: emb,
    queryText: priorUserMessage,
  });
  return hits.map((h) => Number(h.id));
}

async function runCase(
  buddyId: string,
  c: Case,
): Promise<{
  id: string;
  ok: boolean;
  mode: string;
  reasons: string[];
  videos: string[];
  bestDistance: number | null;
  sample: string;
}> {
  const continuing = isContinuingFollowUp(c.message);
  let priorChunkIds = c.priorChunkIds ?? [];
  if (c.expectReuse && priorChunkIds.length === 0 && c.priorUserMessage) {
    priorChunkIds = await seedPriorChunks(buddyId, c.priorUserMessage);
  }

  let mode: "reuse" | "search" = "search";
  let hits: ChunkHit[] = [];

  if (continuing && priorChunkIds.length > 0) {
    hits = await getChunksByIds({ buddyId, chunkIds: priorChunkIds });
    if (hits.length > 0) mode = "reuse";
  }

  if (mode === "search") {
    const embedText = buildRetrievalEmbedText({
      message: c.message,
      priorUserMessage: c.priorUserMessage,
      enrichWithPriorUser: continuing,
    });
    const emb = await embedQuery(embedText);
    hits = await retrieveContextChunks({
      buddyId,
      queryEmbedding: emb,
      queryText: embedText,
    });
  }

  const reasons: string[] = [];
  if (c.expectReuse === true && mode !== "reuse") {
    reasons.push(`expected reuse, got ${mode}`);
  }
  if (c.expectReuse === false && mode === "reuse") {
    reasons.push(`expected search, got reuse`);
  }
  if (!passExpectAny(hits, c.expectAny)) {
    reasons.push(`missing expectAny ${JSON.stringify(c.expectAny)}`);
  }
  if (!passExpectVideo(hits, c.expectVideo)) {
    reasons.push(`missing expectVideo ${c.expectVideo}`);
  }
  if (hits.length === 0) reasons.push("no hits");

  // Specific anti-drift check for why-is-that case
  if (c.id === "followup-why-is-that") {
    const blob = hitBlob(hits);
    if (blob.includes("why is that important to you") && !blob.includes("manager")) {
      reasons.push("drifted to discovery 'why is that important'");
    }
  }

  const videos = [...new Set(hits.map((h) => h.source_video_id))];
  const bestDistance =
    hits.length === 0
      ? null
      : Math.min(...hits.map((h) => Number(h.distance) || 0));

  return {
    id: c.id,
    ok: reasons.length === 0,
    mode,
    reasons,
    videos,
    bestDistance,
    sample: hits[0]?.content.slice(0, 100).replace(/\s+/g, " ") ?? "",
  };
}

async function main() {
  assertFollowUpClassifier();
  const buddyId = await getSystemBuddyId();
  console.log(`buddy=${buddyId} cases=${CASES.length}\n`);

  const results = [];
  for (const c of CASES) {
    process.stdout.write(`… ${c.id} `);
    try {
      const r = await runCase(buddyId, c);
      results.push(r);
      console.log(r.ok ? "OK" : `FAIL (${r.reasons.join("; ")})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      results.push({
        id: c.id,
        ok: false,
        mode: "error",
        reasons: [msg],
        videos: [],
        bestDistance: null,
        sample: "",
      });
      console.log(`ERROR ${msg}`);
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log(`\n======== SUMMARY ${passed}/${results.length} passed ========`);
  for (const f of failed) {
    console.log(`- ${f.id}: ${f.reasons.join("; ")}`);
    console.log(`  mode=${f.mode} videos=${f.videos.join(",")} d=${f.bestDistance}`);
    console.log(`  sample: ${f.sample}`);
  }

  // Machine-readable for iteration
  const outPath = "scripts/eval-retrieval-last.json";
  await writeFile(outPath, JSON.stringify({ passed, total: results.length, results }, null, 2));
  console.log(`\nwrote ${outPath}`);

  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
