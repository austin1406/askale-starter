import { inngest } from "@/inngest/client";
import {
  HELP_TEXT,
  classifyOwnerText,
  isOwnerNumber,
  planIntent,
  type AssistantContext,
  type Intent,
} from "@/lib/owner-assistant";
import {
  aiAvailable,
  cancelPending,
  commandsThisMonth,
  confirmPending,
  interpret,
  loadContext,
  savePending,
  textOwner,
} from "@/lib/owner-assistant-server";
import { site } from "@/site.config";
import { reportFailure } from "./shared";

/*
 * "Run it by text" (site.modules.textAssistant). The SMS webhook sends owner/text when the owner
 * texts the business number from their own phone. Questions get an answer right away; anything that
 * changes something is saved and waits for the 4-digit code we text back (only the real owner's phone
 * gets that text, so a faked sender number can't confirm anything).
 * One run at a time per site, so "move Maria" followed quickly by the code can't race.
 */
const cfg = site.modules.textAssistant;

/** The minimum of Inngest's step tools this needs, so tests can pass a stand-in. */
type Step = {
  run: <T>(id: string, fn: () => Promise<T> | T) => Promise<unknown>;
};
type OwnerTextEvent = { data: { from: string; body: string }; ts?: number };

export async function handleOwnerText(event: OwnerTextEvent, step: Step) {
  const { from, body } = event.data;
  // Checked again here: the switch or the owner's number may have changed since the text came in.
  if (!cfg.enabled) return { skipped: "module off" };
  if (!isOwnerNumber(from)) return { skipped: "not the owner" };
  const now = new Date(event.ts ?? Date.now());
  const kind = classifyOwnerText(body, now);

  const reply = async (text: string) => step.run("reply", () => textOwner(from, text));

  switch (kind.type) {
    case "ack":
      return { skipped: "just an acknowledgement" }; // "ok", "thanks": no reply, saves a text
    case "help":
      return reply(HELP_TEXT);
    case "yes_without_code":
      return reply("To confirm, reply with the 4-digit code from my last text (or NO to cancel).");
    case "decline":
      return reply((await step.run("cancel", () => cancelPending())) as string);
    case "confirm":
      return reply((await step.run("confirm", () => confirmPending(kind.code, new Date()))) as string);
  }

  const used = (await step.run("check-cap", () => commandsThisMonth(now))) as number;
  if (used > cfg.monthlyCommandCap) {
    // Tell them once, on the first text over the cap; after that stay quiet until the 1st.
    if (used === cfg.monthlyCommandCap + 1)
      return reply("You've used this month's assistant texts. Use /admin until the 1st, or ask Askale to raise the limit.");
    return { skipped: "monthly command cap" };
  }

  const ctx = (await step.run("load-context", () => loadContext(now))) as AssistantContext;

  let intent: Intent | null = kind.type === "quick" ? kind.intent : null;
  if (!intent) {
    if (!aiAvailable()) return reply(`I only understand simple commands right now.\n${HELP_TEXT}`);
    // An AI error or an answer we can't use gets a plain reply instead of a retry loop.
    intent = (await step.run("understand", async () => {
      try {
        return await interpret(body, ctx);
      } catch (error) {
        console.warn("[text-assistant] AI call failed", error);
        return null;
      }
    })) as Intent | null;
    if (!intent) return reply("Sorry, I couldn't work that out. Try saying it another way, or text HELP for examples.");
  }

  const plan = planIntent(intent, ctx);
  if ("reply" in plan) return reply(plan.reply);
  const pending = plan.pending;
  const ask = plan.ask;
  return reply((await step.run("save-pending", () => savePending(ask, pending, new Date()))) as string);
}

export const ownerAssistant = inngest.createFunction(
  {
    id: "module-text-assistant",
    triggers: [{ event: "owner/text" }],
    concurrency: { limit: 1 },
    onFailure: reportFailure("module-text-assistant"),
  },
  async ({ event, step }) => handleOwnerText({ data: event.data as OwnerTextEvent["data"], ts: event.ts }, step),
);

export const ownerAssistantFunctions = [ownerAssistant];
