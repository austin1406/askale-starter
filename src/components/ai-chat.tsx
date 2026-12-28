"use client";

import { MessageCircle, Send, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Turn = { role: "user" | "assistant"; content: string };

const URL_RE = /(https?:\/\/[^\s)]+[^\s).,!?])/g;

/** Plain text with links made clickable. Never renders HTML from the model. */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} className="underline underline-offset-2">
            {part.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

type Props = { greeting: string; businessName: string };

/**
 * Floating "Ask us" chat bubble. Mounted by the layout only when site.modules.aiChat is available.
 * Hidden in /admin. The pathname needs Suspense on routes that aren't known at build time.
 */
export function AiChat(props: Props) {
  return (
    <Suspense fallback={null}>
      <PublicOnly {...props} />
    </Suspense>
  );
}

function PublicOnly(props: Props) {
  const pathname = usePathname();
  if (pathname.startsWith("/admin") || pathname.startsWith("/auth")) return null;
  return <ChatWidget {...props} />;
}

function ChatWidget({ greeting, businessName }: Props) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, pending]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || pending) return;
    const next: Turn[] = [...turns, { role: "user", content: text.slice(0, 600) }];
    setTurns(next);
    setDraft("");
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The server keeps nothing, so the recent conversation travels with each message.
        body: JSON.stringify({ messages: next.slice(-11) }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) throw new Error(data.error || "Chat isn't available right now.");
      setTurns([...next, { role: "assistant", content: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chat isn't available right now.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3 print:hidden">
      {open && (
        <section
          role="dialog"
          aria-label={`Chat with ${businessName}`}
          className="flex h-[min(32rem,calc(100dvh-6rem))] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        >
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="font-heading text-sm font-semibold">{businessName}</p>
            <Button variant="ghost" size="sm" className="h-8 w-8 px-0" onClick={() => setOpen(false)} aria-label="Close chat">
              <X />
            </Button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
            <p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-muted px-3 py-2">{greeting}</p>
            {turns.map((t, i) => (
              <p
                key={i}
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-2 whitespace-pre-wrap",
                  t.role === "user" ? "ml-auto rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted",
                )}
              >
                {t.role === "assistant" ? <Linkified text={t.content} /> : t.content}
              </p>
            ))}
            {pending && <p className="w-fit rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-muted-foreground">Typing…</p>}
            {error && <p className="text-destructive text-xs">{error}</p>}
          </div>

          <form onSubmit={send} className="flex gap-2 border-t border-border p-3">
            <Input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a question…"
              maxLength={600}
              aria-label="Your question"
              className="flex-1"
            />
            <Button type="submit" size="sm" className="h-10 w-10 px-0" disabled={pending || !draft.trim()} aria-label="Send">
              <Send />
            </Button>
          </form>
          <p className="px-4 pb-3 text-[11px] text-muted-foreground">Automated assistant. For anything urgent, please call.</p>
        </section>
      )}

      <Button size="lg" className="shadow-lg" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Close chat" : "Open chat"}>
        {open ? <X /> : <MessageCircle />}
        <span className={cn(open && "sr-only")}>Ask us</span>
      </Button>
    </div>
  );
}
