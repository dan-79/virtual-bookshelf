/**
 * One pass of the shared-album import, run from the command line:
 *   npm run import:album            read every new photo
 *   npm run import:album -- 3       read at most 3 new photos
 * Exits non-zero with a clear message if the album cannot be read.
 */
import { runAlbumImport } from "../lib/importer";
import { getStore } from "../lib/store";

async function main() {
  const limit = Number(process.argv[2]) || undefined;
  const store = getStore();
  console.log(`Store: ${store.kind}`);
  const r = await runAlbumImport(store, { limit, log: console.log });
  console.log(`\nDone. ${r.processed} photo(s) read, ${r.queued} book(s) queued for review, ${r.skippedVideos} video(s) skipped, ${r.remaining} photo(s) left for the next run.`);
  if (r.errors.length) {
    console.error(`${r.errors.length} photo(s) failed and will be retried next run:\n  ${r.errors.join("\n  ")}`);
    process.exit(2);
  }
}
main().catch((e) => { console.error(`\nALBUM IMPORT FAILED: ${e.message}`); process.exit(1); });
