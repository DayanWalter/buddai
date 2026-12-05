"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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

const STARTER_PROMPTS = [
  "Why should I sell to rich people first?",
  "What do you mean by speed as a company value?",
  "Which businesses sit on the Idiot Index?",
  "How do I find the bottleneck in my business?",
  "How can I use AI to make more money instead of fearing it?",
] as const;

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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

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

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 items-center p-4">
        <Alert variant="destructive" className="w-full">
          <AlertTitle>Buddy unavailable</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!buddy) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 p-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const initials = (buddy.name || "B").slice(0, 1).toUpperCase();

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 p-4 md:p-6">
      <header className="flex shrink-0 items-center gap-3">
        <Avatar className="size-12" size="lg">
          {buddy.icon ? null : (
            <AvatarFallback className="text-sm">{initials}</AvatarFallback>
          )}
        </Avatar>
        <div className="min-w-0">
          <h1 className="text-lg font-medium tracking-tight">{buddy.name}</h1>
          <p className="text-muted-foreground text-sm">
            BuddAI — chat from video knowledge
          </p>
        </div>
      </header>

      {notice ? (
        <Alert className="shrink-0">
          <AlertTitle>Session</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardHeader className="shrink-0 pb-2">
          <CardTitle>Chat</CardTitle>
          <CardDescription>
            Ask about what&apos;s in the videos.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-0!">
          <div
            ref={scrollRef}
            onScroll={onMessagesScroll}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-3"
          >
            <div className="flex w-full min-w-0 flex-col gap-4">
              {messages.length === 0 ? (
                <div className="flex flex-col gap-3">
                  <div className="bg-card w-full min-w-0 max-w-full rounded-lg border px-3 py-2 text-sm">
                    <p className="mb-1 text-xs font-medium opacity-70">
                      {buddy.name}
                    </p>
                    <p className="break-words whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
                      Hey — ask me about what I know from the videos.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    {STARTER_PROMPTS.map((prompt) => (
                      <Button
                        key={prompt}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        className="h-auto justify-start whitespace-normal text-left"
                        onClick={() => void sendMessage(prompt)}
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "flex w-full min-w-0 flex-col gap-2",
                    m.role === "user" ? "items-end pl-8" : "items-stretch pr-2",
                  )}
                >
                  <div
                    className={cn(
                      "w-full min-w-0 max-w-full rounded-lg border px-3 py-2 text-sm",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-card",
                    )}
                  >
                    <p className="mb-1 text-xs font-medium opacity-70">
                      {m.role === "user" ? "You" : buddy.name}
                    </p>
                    <div className="break-words [overflow-wrap:anywhere] leading-relaxed">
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
                    <details className="border-border bg-secondary text-secondary-foreground w-full min-w-0 rounded-lg border px-3 py-2">
                      <summary className="text-muted-foreground cursor-pointer text-xs font-medium select-none">
                        Show sources ({m.sources.length})
                      </summary>
                      <ul className="mt-1.5 flex w-full min-w-0 list-none flex-col gap-1 p-0">
                        {m.sources.map((s, i) => (
                          <li key={`${m.id}-src-${i}`} className="min-w-0">
                            <a
                              href={youtubeTimestampUrl(s.source, s.startMs)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-foreground break-words text-xs leading-relaxed underline-offset-2 hover:underline [overflow-wrap:anywhere]"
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
        </CardContent>
        <Separator />
        <CardFooter className="flex shrink-0 flex-col gap-2 border-0 bg-transparent">
          {sendError ? (
            <Alert variant="destructive" className="w-full">
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>{sendError}</AlertDescription>
            </Alert>
          ) : null}
          <form
            onSubmit={onSubmit}
            className="flex w-full min-w-0 flex-col gap-2 sm:flex-row"
          >
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message Buddy…"
              disabled={busy}
              rows={3}
              className="min-h-[5rem] min-w-0 flex-1 resize-y"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void onSubmit(e as unknown as FormEvent);
                }
              }}
            />
            <Button
              type="submit"
              disabled={busy || !input.trim()}
              className="sm:self-end"
            >
              Send
            </Button>
          </form>
        </CardFooter>
      </Card>
    </div>
  );
}
