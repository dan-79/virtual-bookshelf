import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { saveCover } from "./covers";
import { downloadAsset, listAlbumAssets } from "./icloud";
import { fetchBestCover, lookupBook, sameBook } from "./lookup";
import type { Store } from "./store";
import type { BookInput, QueueInput, QueueItem } from "./types";
import { readBooksFromPhoto } from "./vision";

/** Amazon's own product image for an ASIN: the exact edition owned, and often the only cover a self-published Kindle book has. */
export const amazonCover = (asin: string) => `https://m.media-amazon.com/images/P/${asin}.01._SCLZZZZZZZ_.jpg`;

/**
 * Build a complete proposal for one title: metadata, plus a stored cover and spine colour when a cover exists.
 * `extraCovers` are cover sources known from elsewhere (an Amazon product image); `first` puts them ahead of the catalogue covers.
 */
export async function proposeBook(store: Store, title: string, author: string, topic?: string, extraCovers: string[] = [], first = false, isbn = ""): Promise<BookInput> {
  const { proposal, coverUrls, found } = await lookupBook(title, author, isbn);
  // Keep what was read from the photo when the lookup came back with a different book.
  // A hit by ISBN is the book itself, whatever the catalogue calls it.
  const matched = found && (!!isbn || sameBook({ title, author }, { title: proposal.title, author: proposal.author }));
  const p: BookInput = matched ? proposal : { title, author };
  if (topic) p.topic = topic; // the photo reader's judgement beats the catalogue-subject guess
  const urls = matched ? (first ? [...extraCovers, ...coverUrls] : [...coverUrls, ...extraCovers]) : extraCovers;
  const cover = urls.length ? await fetchBestCover(urls) : null;
  if (cover) {
    Object.assign(p, await saveCover(store, cover));
  }
  return p;
}

/**
 * Read one photo and put each new book it shows into the review queue. Nothing reaches the shelf from here.
 * `fileName` names the stored copy of the photo; without it the name comes from the asset id.
 */
export async function queuePhoto(store: Store, photo: Buffer, source: QueueItem["source"], assetId: string | null, fileName?: string): Promise<QueueItem[]> {
  const jpeg = await sharp(photo).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const found = await readBooksFromPhoto(jpeg);
  if (!found.length) return [];
  const photoPath = await store.saveFile("photos", fileName ?? `${assetId?.replace(/[^\w-]/g, "") || randomUUID()}.jpg`, jpeg, "image/jpeg");
  const [books, pending] = await Promise.all([store.listBooks(), store.listQueue("pending")]);

  // Drop books already waiting in the queue or listed twice in this photo, then look the rest up four at a time.
  const fresh = found.filter((f, i) => {
    const seen = { title: f.title, author: f.author };
    return !pending.some((q) => sameBook(seen, { title: q.proposal.title, author: q.proposal.author })) && !found.slice(0, i).some((g) => sameBook(seen, g));
  });
  const rows: QueueInput[] = [];
  for (let i = 0; i < fresh.length; i += 4) {
    rows.push(
      ...(await Promise.all(
        fresh.slice(i, i + 4).map(async (f): Promise<QueueInput> => {
          const dup = books.find((b) => sameBook({ title: f.title, author: f.author }, b));
          const proposal = dup ? { title: dup.title, author: dup.author } : await proposeBook(store, f.title, f.author, f.topic);
          const match = dup ?? books.find((b) => sameBook(proposal, b));
          return { source, asset_id: assetId, photo_path: photoPath, detected_title: f.title, detected_author: f.author, confidence: f.confidence, proposal, duplicate_of: match?.id ?? null };
        }),
      )),
    );
  }
  return store.insertQueue(rows);
}

/** Where the outcome of reading an uploaded photo is recorded, so the page that sent it can ask how it went. */
export const uploadAssetId = (id: string) => `upload:${id}`;
export const uploadFileName = (id: string) => `${id}.jpg`;

/**
 * The slow half of a shelf-photo upload, run by a background function: read the stored photo,
 * queue the books it shows, and record how it went. The upload request itself only stores the photo.
 */
export async function readUpload(store: Store, id: string): Promise<number> {
  const row = { asset_id: uploadAssetId(id), kind: "photo" as const };
  try {
    const items = await queuePhoto(store, await store.readFile("photos", uploadFileName(id)), "upload", null, uploadFileName(id));
    await store.markAsset({ ...row, status: "processed", books_found: items.length, error: null });
    return items.length;
  } catch (e) {
    await store.markAsset({ ...row, status: "error", books_found: 0, error: (e as Error).message });
    throw e;
  }
}

export type ImportResult = { albumTotal: number; newPhotos: number; processed: number; queued: number; skippedVideos: number; remaining: number; errors: string[] };

/**
 * One pass over the shared album: every asset not seen before is read (videos are
 * noted and skipped) and its books go to the review queue. `limit` caps the photos
 * handled per run so a run fits inside a serverless time limit; the rest wait for the next run.
 */
export async function runAlbumImport(store: Store, opts: { limit?: number; log?: (m: string) => void } = {}): Promise<ImportResult> {
  const log = opts.log ?? (() => {});
  const token = process.env.ICLOUD_ALBUM_TOKEN;
  if (!token) throw new Error("ICLOUD_ALBUM_TOKEN is not set.");
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set, so photos cannot be read.");

  const runId = await store.startRun();
  const result: ImportResult = { albumTotal: 0, newPhotos: 0, processed: 0, queued: 0, skippedVideos: 0, remaining: 0, errors: [] };
  try {
    const assets = await listAlbumAssets(token);
    const seen = await store.seenAssetIds();
    const fresh = assets.filter((a) => !seen.has(a.assetId));
    result.albumTotal = assets.length;
    log(`Album has ${assets.length} items; ${fresh.length} not seen before.`);

    for (const a of fresh.filter((x) => x.kind === "video")) {
      await store.markAsset({ asset_id: a.assetId, kind: "video", status: "skipped_video", books_found: 0, error: null });
      result.skippedVideos++;
    }
    const photos = fresh.filter((a) => a.kind === "photo");
    result.newPhotos = photos.length;
    const batch = photos.slice(0, opts.limit ?? photos.length);
    result.remaining = photos.length - batch.length;

    for (const a of batch) {
      try {
        const items = await queuePhoto(store, await downloadAsset(a), "album", a.assetId);
        await store.markAsset({ asset_id: a.assetId, kind: "photo", status: "processed", books_found: items.length, error: null });
        result.processed++;
        result.queued += items.length;
        log(`  ${a.assetId}: ${items.length} queued${items.length ? " (" + items.map((i) => i.proposal.title).join("; ") + ")" : ""}`);
      } catch (e) {
        const msg = (e as Error).message;
        // Recorded as an error so the next run tries this photo again.
        await store.markAsset({ asset_id: a.assetId, kind: "photo", status: "error", books_found: 0, error: msg });
        result.errors.push(`${a.assetId}: ${msg}`);
        log(`  ${a.assetId}: FAILED ${msg}`);
        if (/authentication|api key|credit|permission/i.test(msg)) throw e;
      }
    }
    const failedAll = batch.length > 0 && result.processed === 0;
    await store.finishRun(runId, {
      ok: !result.errors.length,
      new_photos: result.newPhotos,
      queued: result.queued,
      error: result.errors.length ? `${result.errors.length} photo(s) failed. First: ${result.errors[0]}` : null,
    });
    if (failedAll) throw new Error(`Album import: all ${batch.length} photos failed. First error: ${result.errors[0]}`);
    return result;
  } catch (e) {
    await store.finishRun(runId, { ok: false, new_photos: result.newPhotos, queued: result.queued, error: (e as Error).message }).catch(() => {});
    throw e;
  }
}
