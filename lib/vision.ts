import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { TOPICS } from "./types";

const Found = z.object({
  books: z.array(
    z.object({
      title: z.string(),
      author: z.string(),
      topic: z.enum(TOPICS),
      confidence: z.number(),
    }),
  ),
});
export type FoundBook = z.infer<typeof Found>["books"][number];

const SCHEMA = {
  type: "object",
  properties: {
    books: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "The book's title as printed, without the subtitle." },
          author: { type: "string", description: "Author's full name; empty string if it cannot be read or recalled with confidence." },
          topic: { type: "string", enum: [...TOPICS] },
          confidence: { type: "number", description: "0 to 1: how sure you are this exact book is in the photo." },
        },
        required: ["title", "author", "topic", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["books"],
  additionalProperties: false,
} as const;

const PROMPT = `This photo is from a personal library: it shows either a shelf of book spines, a stack of books, or a single book cover.

List every distinct book you can identify. These results go into a review queue that the owner checks by hand, so include a book whenever the visible text is enough to pin it down, and set a lower confidence when you are relying on partial text. Skip spines that are unreadable rather than guessing, and list each book once even if it appears twice. You may complete an author's name from your own knowledge when the title is clearly legible and unambiguous. If the photo contains no books, return an empty list.`;

let client: Anthropic | null = null;

/** Ask Claude which books are visible in a photo. `jpeg` should already be a reasonably sized JPEG. */
export async function readBooksFromPhoto(jpeg: Buffer): Promise<FoundBook[]> {
  client ??= new Anthropic();
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to read this photo.");
  if (response.stop_reason === "max_tokens") throw new Error("Claude's answer was cut off before it finished listing the books.");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = Found.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error("Claude's answer did not match the expected book list format.");
  return parsed.data.books.filter((b) => b.title.trim());
}
