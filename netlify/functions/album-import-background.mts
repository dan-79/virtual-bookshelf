import { timingSafeEqual, createHash } from "node:crypto";
import { runAlbumImport } from "../../lib/importer";
import { getStore } from "../../lib/store";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Reads new shared-album photos into the review queue. Failures throw, so they show in the function log and on /admin. */
export default async (req: Request) => {
  const given = req.headers.get("x-import-secret") ?? "", real = process.env.IMPORT_SECRET ?? "";
  if (!real || !timingSafeEqual(digest(given), digest(real))) return new Response("Forbidden", { status: 403 });
  const r = await runAlbumImport(getStore(), { limit: 20, log: console.log });
  console.log(`Album import: ${r.processed} read, ${r.queued} queued, ${r.remaining} left, ${r.errors.length} failed.`);
  if (r.errors.length) throw new Error(`Album import: ${r.errors.length} photo(s) failed. First: ${r.errors[0]}`);
};
