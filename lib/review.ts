import { SOURCE_FORMAT, cleanTitle, type ImportRow } from "./exports";
import { amazonCover, proposeBook } from "./importer";
import { sameBook } from "./lookup";
import type { Store } from "./store";
import { cleanBookInput, type Book, type BookInput, type Format, type QueueInput, type QueueItem } from "./types";

const union = (a: Format[] = [], b: Format[] = []) => [...new Set([...a, ...b])];

/**
 * Confirm one queue entry. A new book is added to the shelf; an entry that matches a book
 * already there only adds its formats to that book (so a Kindle copy of a shelved book
 * becomes "Print + Kindle" rather than a second spine).
 */
export async function approveItem(store: Store, item: QueueItem, overrides: Record<string, unknown>, books: Book[]): Promise<Book> {
  const reviewed_at = new Date().toISOString();
  const input = cleanBookInput({ ...item.proposal, ...overrides });
  // An imported entry's own formats are facts (it was bought on Kindle, Audible...), so shared settings add to them rather than replace them.
  if (item.proposal.formats?.length) input.formats = union(item.proposal.formats, input.formats);
  if (!input.title) throw new Error("A title is required");
  const existing = books.find((b) => b.id === item.duplicate_of) ?? books.find((b) => sameBook({ title: input.title!, author: input.author }, b));
  const book = existing
    ? await store.updateBook(existing.id, { formats: union(existing.formats, item.proposal.formats) })
    : await store.insertBook(input as BookInput);
  if (!existing) books.push(book);
  // Remember which book this entry became, so a book can show where it came from.
  await store.updateQueue(item.id, { status: "approved", reviewed_at, proposal: { ...item.proposal, _book_id: book.id } });
  return book;
}

/** Put rows read from an export into the queue, unlooked-up. Rows queued before (whatever became of them) are skipped. */
export async function queueImportRows(store: Store, rows: ImportRow[]) {
  const known = await store.queueAssetIds();
  const fresh: QueueInput[] = [];
  for (const r of rows) {
    const asset_id = `${r.source}:${r.asin}`;
    if (known.has(asset_id)) continue;
    known.add(asset_id);
    fresh.push({
      source: r.source, asset_id, photo_path: null, detected_title: r.title, detected_author: r.author, confidence: null, duplicate_of: null,
      proposal: { title: r.title, author: r.author, formats: [SOURCE_FORMAT[r.source]], _pending: true, _bought: r.year, ...(r.gift ? { _gift: true } : {}) },
    });
  }
  for (let i = 0; i < fresh.length; i += 200) await store.insertQueue(fresh.slice(i, i + 200));
  return { added: fresh.length, skipped: rows.length - fresh.length };
}

/**
 * Look one queue entry up (again): fill in cover and details, flag a book already on the
 * shelf, and fold the entry into an identical one already waiting so it is reviewed once.
 * `ready` is the list of other looked-up entries; it is kept current as entries are done.
 */
export async function enrichOne(store: Store, q: QueueItem, ready: QueueItem[], books: Book[]) {
  const imported = q.source === "kindle" || q.source === "audible" || q.source === "amazon";
  const asin = imported ? (q.asset_id ?? "").split(":")[1] : "";
  // An Amazon product image exists for Kindle and Audible titles (print ASINs are ISBNs, which the catalogues already cover).
  const extra = asin && q.source !== "amazon" ? [amazonCover(asin)] : [];
  const full = cleanTitle(q.detected_title), title = full.replace(/\s*:.*$/, (m, i) => (i > 3 ? "" : m));
  const topic = imported ? undefined : q.proposal.topic;
  let p: BookInput = { title, author: q.detected_author };
  try {
    // A print order's Amazon ID is the book's ISBN, so ask for that exact book first.
    if (q.source === "amazon" && /^\d{9}[\dXx]$/.test(asin)) p = await proposeBook(store, title, q.detected_author, topic, extra, false, asin);
    if (!p.info_url) p = await proposeBook(store, title, q.detected_author, topic, extra, q.source === "kindle");
    // Some titles only turn up when searched with their subtitle.
    if (!p.info_url && full !== title) {
      const again = await proposeBook(store, full, q.detected_author, topic, extra, q.source === "kindle");
      if (again.info_url) p = again;
    }
  } catch {
    /* left as read */
  }
  const found = !!p.info_url;
  const formats = q.proposal.formats;
  const twin = ready.find((r) => r.id !== q.id && sameBook(p, { title: r.proposal.title, author: r.proposal.author }));
  if (twin) {
    twin.proposal = { ...twin.proposal, formats: union(twin.proposal.formats, formats) };
    if (!twin.proposal.cover_path && p.cover_path) Object.assign(twin.proposal, { cover_path: p.cover_path, cover_aspect: p.cover_aspect, spine_color: p.spine_color });
    await store.updateQueue(twin.id, { proposal: twin.proposal });
    await store.updateQueue(q.id, { status: "rejected", reviewed_at: new Date().toISOString() });
    return "merged" as const;
  }
  const dup = books.find((b) => sameBook(p, b));
  const proposal: QueueItem["proposal"] = { ...p, title: found ? p.title : imported ? q.detected_title : title };
  if (formats?.length) proposal.formats = formats;
  if (q.proposal._bought) proposal._bought = q.proposal._bought;
  if (q.proposal._gift) proposal._gift = true;
  // On a repeat lookup, keep the topic the entry was already sorted into.
  if (!q.proposal._pending && q.proposal.topic) proposal.topic = q.proposal.topic;
  const done = await store.updateQueue(q.id, {
    proposal,
    // For imports the match is the evidence (title alone when the export had no author); a photo keeps the reader's own confidence.
    // A gift order is held back for a look: the book may never have been ours.
    confidence: imported ? (q.proposal._gift ? 0.5 : found ? (q.detected_author ? 0.9 : 0.75) : 0.3) : q.confidence,
    duplicate_of: dup?.id ?? null,
  });
  const at = ready.findIndex((r) => r.id === q.id);
  if (at >= 0) ready[at] = done; else ready.push(done);
  return found ? ("found" as const) : ("not_found" as const);
}

/** Look up the next few imported rows that have not been looked up yet. */
export async function enrichBatch(store: Store, size: number) {
  const [queue, books] = await Promise.all([store.listQueue("pending", false), store.listBooks()]);
  const waiting = queue.filter((q) => q.proposal._pending);
  const ready = queue.filter((q) => !q.proposal._pending);
  const batch = waiting.slice(0, size);
  await Promise.all(batch.map((q) => enrichOne(store, q, ready, books)));
  return { done: batch.length, remaining: waiting.length - batch.length };
}
