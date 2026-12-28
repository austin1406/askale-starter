import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";

import { aiChatAvailable, chatReply, checkChatRateLimit, takeMonthlyChatSlot } from "@/lib/ai-chat";
import { chatRequestSchema } from "@/lib/chat-schema";
import { site } from "@/site.config";

/**
 * AI chat (site.modules.aiChat). Validates the conversation, applies the per-visitor limit and
 * the monthly cap, then asks Claude for one short reply. Nothing is stored.
 */
export async function POST(request: Request) {
  const noStore = { "Cache-Control": "no-store" };
  if (!aiChatAvailable()) return Response.json({ error: "Chat is off." }, { status: 404, headers: noStore });

  const parsed = chatRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid message." }, { status: 400, headers: noStore });

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  if (!(await checkChatRateLimit(ip))) {
    return Response.json({ error: "You're sending messages quickly. Please wait a few minutes." }, { status: 429, headers: noStore });
  }
  if (!(await takeMonthlyChatSlot())) {
    return Response.json({ error: "Chat is resting for now. Please call or use the contact form." }, { status: 503, headers: noStore });
  }

  try {
    const reply = await chatReply(parsed.data.messages);
    return Response.json({ reply }, { headers: noStore });
  } catch (error) {
    Sentry.captureException(error, { tags: { job: "ai-chat", site: site.name } });
    return Response.json({ error: "Chat isn't available right now. Please call or use the contact form." }, { status: 502, headers: noStore });
  }
}
