import { timingSafeEqual, createHash } from "node:crypto";
import { readUpload } from "../../lib/importer";
import { getStore } from "../../lib/store";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Reads one uploaded shelf photo into the review queue. Started by /api/upload, which has already
 * stored the photo; the outcome is recorded for the admin page to pick up. Failures also throw,
 * so they show in the function log.
 */
export default async (req: Request) => {
  const given = req.headers.get("x-import-secret") ?? "", real = process.env.IMPORT_SECRET ?? "";
  if (!real || !timingSafeEqual(digest(given), digest(real))) return new Response("Forbidden", { status: 403 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return new Response("Bad request", { status: 400 });
  const queued = await readUpload(getStore(), id);
  console.log(`Uploaded photo ${id}: ${queued} queued.`);
};
