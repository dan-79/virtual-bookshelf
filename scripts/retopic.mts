/**
 * Sort every shelf book and waiting queue entry into the current topic list, using Claude.
 * Run after the topic list in lib/types.ts changes.
 * Usage: npx tsx --env-file=.env.local scripts/retopic.mts [--dry] [--from="Old Topic"]
 */
import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "../lib/store";
import { TOPICS } from "../lib/types";

const client = new Anthropic();
const store = getStore();
const dry = process.argv.includes("--dry");
const [books, queue] = await Promise.all([store.listBooks(), store.listQueue("pending", false)]);
type Item = { kind: "book" | "queue"; id: string; title: string; author: string; was: string };
const all: Item[] = [
  ...books.map((b) => ({ kind: "book" as const, id: b.id, title: b.title + (b.year_published ? ` (${b.year_published})` : ""), author: b.author, was: b.topic })),
  ...queue.map((q) => ({ kind: "queue" as const, id: q.id, title: q.proposal.title, author: q.proposal.author ?? "", was: q.proposal.topic ?? "" })),
];
// --from="Some Topic" re-sorts only the entries currently under that topic (after splitting or retiring one).
const from = process.argv.find((x) => x.startsWith("--from="))?.slice(7);
// --queue-source=amazon re-sorts only waiting entries that came from that import.
const qsrc = process.argv.find((x) => x.startsWith("--queue-source="))?.slice(15);
const fromSource = qsrc ? new Set(queue.filter((q) => q.source === qsrc).map((q) => q.id)) : null;
const items = (from ? all.filter((k) => k.was === from) : all).filter((k) => !fromSource || (k.kind === "queue" && fromSource.has(k.id)));
console.log(`Store: ${store.kind}. ${items.length} entries to classify${from ? ` (currently "${from}")` : ""}.`);

const SCHEMA = {
  type: "object",
  properties: { topics: { type: "array", items: { type: "object", properties: { n: { type: "integer" }, topic: { type: "string", enum: [...TOPICS] } }, required: ["n", "topic"], additionalProperties: false } } },
  required: ["topics"],
  additionalProperties: false,
} as const;

async function classify(chunk: Item[]): Promise<Map<number, string>> {
  const list = chunk.map((k, n) => `${n}. ${k.title}${k.author ? ` — ${k.author}` : ""}`).join("\n");
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{
      role: "user",
      content: `These books are from one person's home library, which is browsed by topic. Assign each numbered book the single topic a bookshop would shelve it under, choosing from: ${TOPICS.join("; ")}.\n\nUse what you know about each book rather than only the words in its title. A novel goes under the fiction topic that fits it best: "Classic Fiction" is for enduring literary works, broadly those first published before about 1970 and still read as literature, and "Contemporary Fiction" is for literary and general novels since then; a book you do not recognise goes by its title; use "Reference & Other" only when nothing else fits. Return one entry for every number.\n\n${list}`,
    }],
  });
  if (response.stop_reason !== "end_turn") throw new Error(`Claude stopped early (${response.stop_reason}).`);
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const out = new Map<number, string>();
  for (const t of JSON.parse(text).topics) if ((TOPICS as readonly string[]).includes(t.topic)) out.set(t.n, t.topic);
  return out;
}

const tally: Record<string, number> = {};
let changed = 0, missed = 0;
for (let i = 0; i < items.length; i += 80) {
  const chunk = items.slice(i, i + 80);
  const got = await classify(chunk);
  await Promise.all(chunk.map(async (k, n) => {
    const topic = got.get(n);
    if (!topic) { missed++; return; }
    tally[topic] = (tally[topic] ?? 0) + 1;
    if (topic === k.was) return;
    changed++;
    if (dry) return;
    if (k.kind === "book") await store.updateBook(k.id, { topic });
    else { const q = queue.find((x) => x.id === k.id)!; await store.updateQueue(k.id, { proposal: { ...q.proposal, topic } }); }
  }));
  console.log(`  ${Math.min(i + 80, items.length)}/${items.length}`);
}
console.log(`${dry ? "Would change" : "Changed"} ${changed}; ${missed} got no answer and were left alone.`);
console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n}  ${t}`).join("\n"));
