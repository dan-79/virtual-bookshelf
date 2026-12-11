import { requireAdmin, secretMatches } from "@/lib/auth";
import { backgroundAvailable, startBackground } from "@/lib/background";
import { runAlbumImport } from "@/lib/importer";
import { getStore } from "@/lib/store";

export const maxDuration = 300;

/** Run one pass of the shared-album import. Called by the owner from /admin, or by the nightly job with the import secret. */
export async function POST(req: Request) {
  const bySecret = secretMatches(req.headers.get("x-import-secret"), "IMPORT_SECRET");
  if (!bySecret) {
    const no = await requireAdmin();
    if (no) return no;
  }
  // From /admin on the live site: start the background import and answer at once. The page watches for the new run.
  // (Missing album or Claude settings fall through to the inline run below, which reports them.)
  if (!bySecret && backgroundAvailable() && process.env.ICLOUD_ALBUM_TOKEN && process.env.ANTHROPIC_API_KEY) {
    try {
      const before = (await getStore().lastRun())?.id ?? null;
      await startBackground("album-import-background");
      return Response.json({ started: true, before }, { status: 202 });
    } catch (e) {
      console.error("Could not start the background import; running it in this request instead.", e);
    }
  }
  const limit = Number(new URL(req.url).searchParams.get("limit")) || 3;
  try {
    return Response.json(await runAlbumImport(getStore(), { limit }));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
