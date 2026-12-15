import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AdminHeader } from "@/app/admin/admin-header";
import { Badge } from "@/components/ui/badge";
import { requireStaff } from "@/lib/admin-auth";
import { displayName, type MessageRow } from "@/lib/leads";
import { site } from "@/site.config";

export default function InboxPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <Inbox />
    </Suspense>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timeZone });

type Row = MessageRow & { contact_id: string; contacts: { id: string; name: string | null; phone: string | null; email: string | null } | null };

/**
 * One line per customer, newest conversation first. "Needs reply" = their text is the last
 * message. Replies are written on the customer's page. Automation plans only (site.crm.inbox).
 */
async function Inbox() {
  const { supabase, email } = await requireStaff();
  if (!site.crm.inbox.enabled) notFound();

  const { data, error } = await supabase
    .from("messages")
    .select("id, created_at, channel, direction, kind, to_address, from_address, body, status, contact_id, contacts(id, name, phone, email)")
    .not("contact_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);
  const rows = (data ?? []) as unknown as Row[];

  const threads = new Map<string, { last: Row; count: number }>();
  for (const m of rows) {
    const t = threads.get(m.contact_id);
    if (t) t.count++;
    else threads.set(m.contact_id, { last: m, count: 1 });
  }
  const list = [...threads.values()];
  const waiting = list.filter((t) => t.last.direction === "inbound").length;

  return (
    <>
      <AdminHeader title="Inbox" email={email} current="inbox" />
      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        Every text and email with your customers. Open a customer to reply by text or email. Replies to your emails land in your
        normal email inbox. {waiting > 0 && <strong className="text-foreground">{waiting} waiting for a reply.</strong>}
      </p>

      {error && (
        <p role="alert" className="mt-6 rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          Couldn&apos;t load messages: {error.message}
        </p>
      )}
      {!error && list.length === 0 && <p className="mt-8 text-muted-foreground">No conversations yet.</p>}

      {list.length > 0 && (
        <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
          {list.map(({ last, count }) => (
            <li key={last.contact_id}>
              <Link href={`/admin/contacts/${last.contact_id}`} className="block px-4 py-3 transition-colors hover:bg-muted/50">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    {last.contacts ? displayName(last.contacts) : "Unknown"}
                    {last.direction === "inbound" && <Badge className="border-accent py-0.5 text-accent">Needs reply</Badge>}
                  </span>
                  <time className="font-mono text-xs text-muted-foreground" dateTime={last.created_at}>
                    {dateFmt.format(new Date(last.created_at))}
                  </time>
                </div>
                <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                  <span className="font-mono text-xs">
                    {last.direction === "inbound" ? "Them" : last.kind === "inbox" ? "You" : "Auto"} · {last.channel === "sms" ? "text" : "email"} ·{" "}
                  </span>
                  {last.body}
                </p>
                <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {count} {count === 1 ? "message" : "messages"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
