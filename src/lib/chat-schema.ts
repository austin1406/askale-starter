import { z } from "zod";

/** What the chat bubble sends to /api/chat. The last turn must be the visitor's. */
export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(12)
    .refine((m) => m[0].role === "user" && m[m.length - 1].role === "user", "Must start and end with the visitor")
    .refine((m) => m.filter((t) => t.role === "user").every((t) => t.content.length <= 600), "Message too long"),
});
