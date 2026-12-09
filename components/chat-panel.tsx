"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  type LucideIcon,
  Funnel,
  Gem,
  Moon,
  Scale,
  Sun,
  Zap,
} from "lucide-react";
import ReactMarkdown from "react-markdown";

import { GitHubMark } from "@/components/github-mark";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type SystemBuddy = {
  id: string;
  name: string;
  icon: string | null;
  kind: "system";
};

type ChatSource = {
  chunkId?: number;
  source: string;
  title: string | null;
  startMs: number | null;
  endMs: number | null;
  excerpt: string;
  distance: number;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
};

const THEME_KEY = "buddai-theme";
const GITHUB_REPO = "https://github.com/DayanWalter/buddai";

const STARTER_PROMPTS: ReadonlyArray<{
  label: string;
  prompt: string;
  icon: LucideIcon;
}> = [
  {
    label: "Sell to rich people first",
    prompt: "Why should I sell to rich people first?",
    icon: Gem,
  },
  {
    label: "Speed as a company value",
    prompt: "What do you mean by speed as a company value?",
    icon: Zap,
  },
  {
    label: "Businesses on the Idiot Index",
    prompt: "Which businesses sit on the Idiot Index?",
    icon: Scale,
  },
  {
    label: "Find the bottleneck",
    prompt: "How do I find the bottleneck in my business?",
    icon: Funnel,
  },
];

function formatTimestamp(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "—";
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function youtubeTimestampUrl(
  videoId: string,
  startMs: number | null | undefined,
): string {
  const base = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  if (startMs == null || Number.isNaN(startMs)) return base;
  const t = Math.max(0, Math.floor(startMs / 1000));
  return `${base}&t=${t}s`;
}

function sourceLabel(s: ChatSource): string {
  const range =
    s.endMs != null
      ? `${formatTimestamp(s.startMs)}–${formatTimestamp(s.endMs)}`
      : formatTimestamp(s.startMs);
  return `${s.title ?? s.source} · ${range} · ${s.source}`;
}

function TypingDots() {
  return (
    <span
      className="inline-flex h-4 items-center gap-1"
      aria-label="Buddy is typing"
    >
      <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full [animation-delay:-0.3s]" />
      <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full [animation-delay:-0.15s]" />
      <span className="bg-muted-foreground size-1.5 animate-bounce rounded-full" />
    </span>
  );
}

function MessageMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      components={{
        p: ({ children }) => (
          <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>
        ),
        ul: ({ children }) => (
          <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
        ),
        ol: ({ children }) => (
          <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">
            {children}
          </ol>
        ),
        li: ({ children }) => (
          <li className="leading-relaxed [&>p]:mb-0">{children}</li>
        ),
        strong: ({ children }) => (
          <strong className="font-semibold">{children}</strong>
        ),
        em: ({ children }) => <em className="italic">{children}</em>,
        a: ({ href, children }) => (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {children}
          </a>
        ),
        code: ({ children }) => (
          <code className="bg-muted rounded px-1 py-0.5 font-mono text-[0.85em]">
            {children}
          </code>
        ),
        h1: ({ children }) => (
          <p className="mb-2 font-semibold last:mb-0">{children}</p>
        ),
        h2: ({ children }) => (
          <p className="mb-2 font-semibold last:mb-0">{children}</p>
        ),
        h3: ({ children }) => (
          <p className="mb-2 font-semibold last:mb-0">{children}</p>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

/** Parse one or more SSE frames from a buffer; returns leftover incomplete bytes. */
function consumeSseBuffer(
  buffer: string,
  onEvent: (event: string, data: unknown) => void,
): string {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const part of parts) {
    if (!part.trim()) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;
    const raw = dataLines.join("\n");
    try {
      onEvent(eventName, JSON.parse(raw) as unknown);
    } catch {
      onEvent(eventName, raw);
    }
  }
  return rest;
}

function readStoredTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
}

function applyTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  window.localStorage.setItem(THEME_KEY, theme);
}

export function ChatPanel() {
  const [buddy, setBuddy] = useState<SystemBuddy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [previousInteractionId, setPreviousInteractionId] = useState<
    string | undefined
  >(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

  const active = messages.length > 0;

  useEffect(() => {
    const t = readStoredTheme();
    setTheme(t);
    applyTheme(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/buddies/system");
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to load buddy");
        }
        if (!cancelled) setBuddy(data as SystemBuddy);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : "Failed to load buddy");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  function onMessagesScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  }

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    applyTheme(next);
  }

  async function sendMessage(raw: string) {
    if (!buddy || busy) return;
    const message = raw.trim();
    if (!message) return;

    stickToBottomRef.current = true;

    const priorUserMessage = [...messages]
      .reverse()
      .find((m) => m.role === "user")?.content;
    const priorAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.content.trim());
    const priorChunkIds = (priorAssistant?.sources ?? [])
      .map((s) => s.chunkId)
      .filter((id): id is number => typeof id === "number" && id > 0);

    const assistantId = crypto.randomUUID();

    setSendError(null);
    setNotice(null);
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: message },
      { id: assistantId, role: "assistant", content: "", sources: [] },
    ]);
    setBusy(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          buddyId: buddy.id,
          previousInteractionId,
          ...(priorUserMessage ? { priorUserMessage } : {}),
          ...(priorChunkIds.length > 0 ? { priorChunkIds } : {}),
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !contentType.includes("text/event-stream")) {
        let errMsg = `Chat failed (${res.status})`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) errMsg = data.error;
        } catch {
          /* ignore */
        }
        throw new Error(errMsg);
      }

      if (!res.body) throw new Error("Chat stream unavailable");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError: string | null = null;
      let gotDone = false;

      const handleEvent = (event: string, data: unknown) => {
        const payload =
          data && typeof data === "object"
            ? (data as Record<string, unknown>)
            : {};

        if (event === "sources" && Array.isArray(payload.sources)) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, sources: payload.sources as ChatSource[] }
                : m,
            ),
          );
          return;
        }

        if (event === "delta" && typeof payload.text === "string") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content + payload.text }
                : m,
            ),
          );
          return;
        }

        if (event === "done") {
          gotDone = true;
          if (payload.restarted) {
            setNotice(
              typeof payload.notice === "string"
                ? payload.notice
                : "Your previous chat is too old — starting a new one.",
            );
          }
          setPreviousInteractionId(
            typeof payload.interactionId === "string"
              ? payload.interactionId
              : undefined,
          );
          return;
        }

        if (event === "error") {
          streamError =
            typeof payload.error === "string"
              ? payload.error
              : "Chat stream failed";
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = consumeSseBuffer(buffer, handleEvent);
      }
      buffer += decoder.decode();
      consumeSseBuffer(buffer, handleEvent);

      if (streamError) throw new Error(streamError);
      if (!gotDone) throw new Error("Chat stream ended unexpectedly");
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
      setSendError(err instanceof Error ? err.message : "Chat failed");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await sendMessage(input);
  }

  const shellHeader = (
    <header className="border-border bg-card shrink-0 border-b">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3 md:px-6">
        <span className="text-sm font-semibold tracking-tight">BuddAI</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label={
              theme === "light" ? "Switch to dark" : "Switch to light"
            }
          >
            {theme === "light" ? (
              <Moon className="size-4" />
            ) : (
              <Sun className="size-4" />
            )}
          </Button>
          <a
            href={GITHUB_REPO}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Source on GitHub"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <GitHubMark className="size-4" />
          </a>
        </div>
      </div>
    </header>
  );

  if (loadError) {
    return (
      <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col">
        {shellHeader}
        <div className="mx-auto flex w-full max-w-2xl flex-1 items-center p-4">
          <Alert variant="destructive" className="w-full">
            <AlertTitle>Buddy unavailable</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  if (!buddy) {
    return (
      <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col">
        {shellHeader}
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 px-4">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-5 w-72" />
          <div className="grid w-full gap-2 sm:grid-cols-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  const composer = (
    <form
      onSubmit={onSubmit}
      className={cn(
        "border-border bg-card flex w-full flex-col gap-2 rounded-2xl border p-3 shadow-sm",
        active && "rounded-xl",
      )}
    >
      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Ask Buddy about the videos…"
        disabled={busy}
        rows={active ? 2 : 3}
        className="placeholder:text-muted-foreground min-h-[3rem] w-full resize-none bg-transparent text-sm outline-none disabled:opacity-60"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void sendMessage(input);
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        {sendError ? (
          <p className="text-destructive min-w-0 flex-1 truncate text-xs">
            {sendError}
          </p>
        ) : (
          <span />
        )}
        <Button
          type="submit"
          size="icon"
          disabled={busy || !input.trim()}
          className="size-9 shrink-0 rounded-full"
          aria-label="Send"
        >
          <ArrowUp className="size-4" />
        </Button>
      </div>
    </form>
  );

  return (
    <div className="bg-background text-foreground flex h-full min-h-0 flex-1 flex-col">
      {shellHeader}

      {notice ? (
        <div className="border-border shrink-0 border-b px-4 py-2 md:px-6">
          <Alert className="mx-auto max-w-2xl">
            <AlertTitle>Session</AlertTitle>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {!active ? (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-8 px-4 pb-24">
          <div className="space-y-3 text-center">
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Ask your Buddy.
            </h1>
            <p className="text-muted-foreground text-base md:text-lg">
              Chat grounded in video transcripts.
            </p>
          </div>
          <div className="grid w-full gap-2 sm:grid-cols-2">
            {STARTER_PROMPTS.map(({ label, prompt, icon: Icon }) => (
              <button
                key={prompt}
                type="button"
                disabled={busy}
                onClick={() => void sendMessage(prompt)}
                className="border-border bg-card hover:border-foreground/20 flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-sm leading-snug shadow-sm transition-colors disabled:opacity-50"
              >
                <Icon
                  className="text-muted-foreground size-4 shrink-0"
                  aria-hidden
                />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {composer}
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onScroll={onMessagesScroll}
            className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-x-hidden overflow-y-auto px-4 py-6"
          >
            <div className="flex w-full min-w-0 flex-col gap-5">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "flex w-full min-w-0 flex-col gap-2",
                    m.role === "user" ? "items-end" : "items-stretch",
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[92%] min-w-0 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/60",
                    )}
                  >
                    {m.role === "assistant" ? (
                      <p className="text-muted-foreground mb-1 text-xs font-medium">
                        {buddy.name}
                      </p>
                    ) : null}
                    <div className="break-words [overflow-wrap:anywhere]">
                      {m.content ? (
                        m.role === "assistant" ? (
                          <MessageMarkdown content={m.content} />
                        ) : (
                          <p className="whitespace-pre-wrap">{m.content}</p>
                        )
                      ) : m.role === "assistant" && busy ? (
                        <TypingDots />
                      ) : null}
                    </div>
                  </div>
                  {m.role === "assistant" &&
                  m.sources &&
                  m.sources.length > 0 ? (
                    <details className="text-muted-foreground max-w-[92%] text-xs">
                      <summary className="cursor-pointer select-none">
                        Sources ({m.sources.length})
                      </summary>
                      <ul className="mt-1.5 flex list-none flex-col gap-1 p-0">
                        {m.sources.map((s, i) => (
                          <li key={`${m.id}-src-${i}`} className="min-w-0">
                            <a
                              href={youtubeTimestampUrl(s.source, s.startMs)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-foreground break-words underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                            >
                              {sourceLabel(s)}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          <div className="border-border shrink-0 border-t px-4 py-3 md:px-6">
            <div className="mx-auto max-w-2xl">{composer}</div>
          </div>
        </>
      )}
    </div>
  );
}
