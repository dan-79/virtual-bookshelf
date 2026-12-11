/**
 * Queue the books found in Amazon export CSV files for review and look them up.
 * The same reader the admin page uses, for exports too large or numerous to upload by hand.
 * Usage: npx tsx --env-file=.env.local scripts/import-export.mts "<file.csv>" [...more] [--dry]
 */
import fs from "node:fs";
import path from "node:path";
import { readExportFile, type ImportRow } from "../lib/exports";
import { enrichBatch, queueImportRows } from "../lib/review";
import { getStore } from "../lib/store";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const rows: ImportRow[] = [];
for (const f of files) {
  const p = readExportFile(path.basename(f), fs.readFileSync(f, "utf8"));
  console.log(`${path.basename(f)}: read as ${p.guess ?? "nothing"}; ${p.rows.length} books in ${p.total} rows. ${p.note}`);
  if (p.guess) rows.push(...p.rows.map((r) => ({ ...r, source: p.guess! })));
}
console.log(`gift orders: ${rows.filter((r) => r.gift).length}; years ${Math.min(...rows.map((r) => r.year ?? 9999))}-${Math.max(...rows.map((r) => r.year ?? 0))}`);
if (process.argv.includes("--dry")) process.exit(0);
const store = getStore();
console.log(`Store: ${store.kind}.`, await queueImportRows(store, rows));
for (;;) {
  const r = await enrichBatch(store, 5);
  if (r.done && r.remaining % 100 < 5) console.log(`${r.remaining} to go`);
  if (!r.remaining || !r.done) break;
}
console.log("Done.");
