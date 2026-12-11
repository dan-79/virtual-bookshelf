/**
 * Queue a prepared list of books for review and look them up.
 * Input: a JSON file of [{ source: "kindle" | "audible" | "amazon", asin, title, author, year }].
 * Usage: npx tsx --env-file=.env.local scripts/import-list.mts rows.json
 */
import fs from "node:fs";
import { cleanTitle, type ImportRow } from "../lib/exports";
import { enrichBatch, queueImportRows } from "../lib/review";
import { getStore } from "../lib/store";

const rows: ImportRow[] = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).map((r: ImportRow) => ({ ...r, title: cleanTitle(r.title) }));
const store = getStore();
console.log(`Store: ${store.kind}. ${rows.length} rows.`);
console.log(await queueImportRows(store, rows));
for (;;) {
  const r = await enrichBatch(store, 5);
  if (r.done) console.log(`looked up ${r.done}, ${r.remaining} to go`);
  if (!r.remaining || !r.done) break;
}
console.log("Done.");
