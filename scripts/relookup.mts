/**
 * Look up again every waiting review-queue entry that has no cover (or pass --all for
 * every waiting entry). Use after the matching rules or cover sources improve.
 * Usage: npx tsx --env-file=.env.local scripts/relookup.mts [--all] [--dry]
 */
import { enrichOne } from "../lib/review";
import { getStore } from "../lib/store";

const store = getStore();
const [queue, books] = await Promise.all([store.listQueue("pending", false), store.listBooks()]);
const ready = queue.filter((q) => !q.proposal._pending);
// --source=amazon limits the pass to one import (and looks every entry of it up again).
const src = process.argv.find((x) => x.startsWith("--source="))?.slice(9);
const todo = ready.filter((q) => (src ? q.source === src : process.argv.includes("--all") || !q.proposal.cover_path));
console.log(`Store: ${store.kind}. ${todo.length} entries to look up again.`);
if (process.argv.includes("--dry")) process.exit(0);
const tally: Record<string, number> = { found: 0, not_found: 0, merged: 0, cover: 0 };
for (let i = 0; i < todo.length; i += 4) {
  const res = await Promise.all(todo.slice(i, i + 4).map((q) => enrichOne(store, q, ready, books)));
  res.forEach((r) => tally[r]++);
  if ((i + 4) % 40 === 0) console.log(`  ${Math.min(i + 4, todo.length)}/${todo.length}`);
}
const after = (await store.listQueue("pending", false)).filter((q) => todo.some((t) => t.id === q.id));
console.log(`Matched ${tally.found}, still unmatched ${tally.not_found}, folded into another entry ${tally.merged}. Now with a cover: ${after.filter((q) => q.proposal.cover_path).length} of ${after.length} remaining.`);
