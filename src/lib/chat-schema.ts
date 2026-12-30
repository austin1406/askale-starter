import { z } from "zod";

/**
 * What the chat bubble sends to /api/chat. The visitor's own messages are capped at 600 characters
 * and the conversation at 12 turns. It's tidied rather than refused where the browser can't help it:
 * a long bot reply is cut to 2,000 characters, and turns before the visitor's first message are
 * dropped (after a failed send the history can start with a bot reply once it's trimmed).
 * The last turn must be the visitor's.
 */
export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.discriminatedUnion("role", [
        z.object({ role: z.literal("user"), content: z.string().trim().min(1, "Empty message").max(600, "Message too long") }),
        z.object({
          role: z.literal("assistant"),
          content: z
            .string()
            .trim()
            .min(1)
            .max(8000)
            .transform((s) => s.slice(0, 2000)),
        }),
      ]),
    )
    .min(1)
    .max(12)
    .transform((m) => m.slice(Math.max(0, m.findIndex((t) => t.role === "user"))))
    .refine((m) => m.length > 0 && m[0].role === "user" && m[m.length - 1].role === "user", "Must end with the visitor"),
});
