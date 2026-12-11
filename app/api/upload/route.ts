import { randomUUID } from "node:crypto";
import { requireAdmin } from "@/lib/auth";
import { backgroundAvailable, startBackground } from "@/lib/background";
import { saveCover } from "@/lib/covers";
import { queuePhoto, uploadAssetId, uploadFileName } from "@/lib/importer";
import { prepareCover } from "@/lib/lookup";
import { getStore } from "@/lib/store";

export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** How the background reading of an uploaded shelf photo is going: running, processed (with the number queued) or error. */
export async function GET(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const id = new URL(req.url).searchParams.get("job") ?? "";
  if (!UUID.test(id)) return Response.json({ error: "Unknown job" }, { status: 400 });
  const a = await getStore().getAsset(uploadAssetId(id));
  return Response.json(a ? { status: a.status, queued: a.books_found, error: a.error } : { status: "running" });
}

/**
 * kind=shelf: read the photo and queue the books it shows for review. On the live site the reading
 * runs in a background function and the answer is { job }; ask GET ?job= how it went.
 * kind=cover: store the photo as a cover; with bookId it replaces that book's cover.
 */
export async function POST(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return Response.json({ error: "No photo received" }, { status: 400 });
  if (file.size > 25e6) return Response.json({ error: "That photo is over 25 MB" }, { status: 400 });
  const data = Buffer.from(await file.arrayBuffer());
  const store = getStore();
  try {
    if (form.get("kind") === "cover") {
      const cover = await prepareCover(data);
      const fields = await saveCover(store, cover);
      const bookId = form.get("bookId");
      return Response.json({ cover: fields, book: typeof bookId === "string" && bookId ? await store.updateBook(bookId, fields) : null });
    }
    if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: "ANTHROPIC_API_KEY is not set, so shelf photos cannot be read yet." }, { status: 503 });
    if (backgroundAvailable()) {
      try {
        const id = randomUUID();
        await store.saveFile("photos", uploadFileName(id), data, file.type || "image/jpeg");
        await startBackground("photo-read-background", { id });
        return Response.json({ job: id }, { status: 202 });
      } catch (e) {
        console.error("Could not hand the photo to the background function; reading it in this request instead.", e);
      }
    }
    const items = await queuePhoto(store, data, "upload", null);
    return Response.json({ queued: items.length });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
