"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/8bit/alert";
import { Avatar, AvatarFallback } from "@/components/ui/8bit/avatar";
import { Badge } from "@/components/ui/8bit/badge";
import { Button } from "@/components/ui/8bit/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/8bit/card";
import { ScrollArea } from "@/components/ui/8bit/scroll-area";
import { Separator } from "@/components/ui/8bit/separator";
import { Skeleton } from "@/components/ui/8bit/skeleton";
import { Textarea } from "@/components/ui/8bit/textarea";

type SystemBuddy = {
  id: string;
  name: string;
  icon: string | null;
  kind: "system";
};

type ChatSource = {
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
  const bottomRef = useRef<HTMLDivElement | null>(null);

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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!buddy || busy) return;
    const message = input.trim();
    if (!message) return;

    setSendError(null);
    setNotice(null);
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: message },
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? `Chat failed (${res.status})`);
      }

      if (data.restarted) {
        setNotice(
          typeof data.notice === "string"
            ? data.notice
            : "Dein vorheriger Chat ist zu alt, wir fangen neu an.",
        );
        setMessages((prev) => {
          // Keep visible history but mark soft-restart; continue chatting
          return prev;
        });
      }

      setPreviousInteractionId(
        typeof data.interactionId === "string" ? data.interactionId : undefined,
      );
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: String(data.answer ?? ""),
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ]);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Chat failed");
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 items-center p-4">
        <Alert variant="destructive" className="w-full">
          <AlertTitle className="retro">Buddy unavailable</AlertTitle>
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
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4 md:p-6">
      <header className="flex items-center gap-3">
        <Avatar className="size-12" variant="pixel" font="retro">
          {buddy.icon ? null : (
            <AvatarFallback className="retro text-sm">{initials}</AvatarFallback>
          )}
        </Avatar>
        <div>
          <h1 className="retro text-lg tracking-wide">{buddy.name}</h1>
          <p className="text-muted-foreground text-sm">
            BuddAI — chat from video knowledge
          </p>
        </div>
      </header>

      {notice ? (
        <Alert>
          <AlertTitle className="retro text-xs">Session</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="flex min-h-0 flex-1 flex-col">
        <CardHeader className="pb-2">
          <CardTitle className="retro text-sm">Chat</CardTitle>
          <CardDescription>
            Reload starts a fresh chat. Sources come from the seed transcript.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex min-h-0 flex-1 flex-col p-0">
          <ScrollArea className="h-[min(55vh,28rem)] px-4 py-3">
            <div className="flex flex-col gap-4">
              {messages.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Ask Buddy anything covered in the Hormozi seed video.
                </p>
              ) : null}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.role === "user"
                      ? "ml-8 flex flex-col gap-1"
                      : "mr-4 flex flex-col gap-2"
                  }
                >
                  <div
                    className={
                      m.role === "user"
                        ? "bg-primary text-primary-foreground border-foreground border-2 px-3 py-2 text-sm"
                        : "bg-card border-foreground border-2 px-3 py-2 text-sm"
                    }
                  >
                    <p className="retro mb-1 text-[10px] opacity-70">
                      {m.role === "user" ? "You" : buddy.name}
                    </p>
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {m.content}
                    </p>
                  </div>
                  {m.role === "assistant" && m.sources && m.sources.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="retro text-muted-foreground text-[10px]">
                        Sources
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {m.sources.map((s, i) => (
                          <Badge
                            key={`${m.id}-src-${i}`}
                            variant="secondary"
                            className="max-w-full whitespace-normal text-left"
                          >
                            <span className="retro text-[9px]">
                              {s.title ?? s.source} · {formatTimestamp(s.startMs)}
                            </span>
                            <span className="mt-1 block text-[11px] font-normal opacity-80">
                              {s.excerpt}
                            </span>
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
              {busy ? (
                <div className="mr-4 flex flex-col gap-2">
                  <Skeleton className="h-16 w-3/4" />
                  <Skeleton className="h-8 w-1/2" />
                </div>
              ) : null}
              <div ref={bottomRef} />
            </div>
          </ScrollArea>
        </CardContent>
        <Separator />
        <CardFooter className="flex flex-col gap-2 p-4">
          {sendError ? (
            <Alert variant="destructive" className="w-full">
              <AlertTitle className="retro text-xs">Error</AlertTitle>
              <AlertDescription>{sendError}</AlertDescription>
            </Alert>
          ) : null}
          <form onSubmit={onSubmit} className="flex w-full flex-col gap-2 sm:flex-row">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message Buddy…"
              disabled={busy}
              rows={3}
              className="min-h-[5rem] flex-1 resize-none"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void onSubmit(e as unknown as FormEvent);
                }
              }}
            />
            <Button type="submit" disabled={busy || !input.trim()} className="sm:self-end">
              Send
            </Button>
          </form>
        </CardFooter>
      </Card>
    </div>
  );
}
