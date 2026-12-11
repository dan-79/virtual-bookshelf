import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { BOOK_DEFAULTS, type AssetRow, type Book, type BookInput, type ImportRun, type QueueInput, type QueueItem } from "./types";

/**
 * One small data interface with two backends: Supabase (the real one) and a JSON
 * file under .data/ that stands in when no Supabase project is configured.
 */
export interface Store {
  kind: "supabase" | "local";
  listBooks(): Promise<Book[]>;
  insertBook(b: BookInput): Promise<Book>;
  updateBook(id: string, patch: Partial<BookInput>): Promise<Book>;
  deleteBook(id: string): Promise<void>;
  /** `withPhotos` adds a viewable photo link to each entry; pass false when the links are not needed. */
  listQueue(status: QueueItem["status"], withPhotos?: boolean): Promise<QueueItem[]>;
  /** The asset ids of every queue entry ever made, whatever its status. */
  queueAssetIds(): Promise<Set<string>>;
  getQueue(id: string): Promise<QueueItem | null>;
  /** The approved queue entries a book came from, oldest first, with photo links. */
  sourcesFor(bookId: string): Promise<QueueItem[]>;
  insertQueue(items: QueueInput[]): Promise<QueueItem[]>;
  updateQueue(id: string, patch: Partial<QueueItem>): Promise<QueueItem>;
  seenAssetIds(): Promise<Set<string>>;
  markAsset(row: AssetRow): Promise<void>;
  /** One recorded asset, or null when nothing has been recorded under that id yet. */
  getAsset(id: string): Promise<AssetRow | null>;
  startRun(): Promise<string>;
  finishRun(id: string, patch: Partial<ImportRun>): Promise<void>;
  lastRun(): Promise<ImportRun | null>;
  /** Saves a file and returns what to keep in the database: a public URL for covers, a storage path for photos. */
  saveFile(bucket: "covers" | "photos", name: string, data: Buffer, contentType: string): Promise<string>;
  /** Reads back a file saved with saveFile. */
  readFile(bucket: "covers" | "photos", name: string): Promise<Buffer>;
}

export function supabaseConfigured() {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

let cached: Store | null = null;
export function getStore(): Store {
  if (cached) return cached;
  if (supabaseConfigured()) cached = supabaseStore();
  else if (process.env.NETLIFY || process.env.CONTEXT) throw new Error("Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  else cached = localStore();
  return cached;
}

/* ------------------------------ Supabase ------------------------------ */

function supabaseStore(): Store {
  const db: SupabaseClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`Supabase ${what} failed: ${r.error.message}`);
    return r.data as T;
  };
  // Supabase returns at most 1000 rows per request, so long lists are read page by page.
  const all = async <T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = must(await page(from, from + 999), what);
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  };
  const withPhotoUrls = async (items: QueueItem[]) => {
    const paths = items.map((i) => i.photo_path).filter((p): p is string => !!p);
    if (!paths.length) return items;
    const { data } = await db.storage.from("photos").createSignedUrls([...new Set(paths)], 3600);
    const map = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
    // (one request covers every distinct photo; there are far fewer photos than entries)
    return items.map((i) => ({ ...i, photo_url: i.photo_path ? map.get(i.photo_path) ?? null : null }));
  };
  return {
    kind: "supabase",
    async listBooks() {
      return all<Book>("list books", (a, b) => db.from("books").select("*").order("created_at").order("id").range(a, b));
    },
    async insertBook(b) {
      return must(await db.from("books").insert(b).select().single(), "insert book");
    },
    async updateBook(id, patch) {
      return must(await db.from("books").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single(), "update book");
    },
    async deleteBook(id) {
      must(await db.from("books").delete().eq("id", id), "delete book");
    },
    async listQueue(status, withPhotos = true) {
      const rows = await all<QueueItem>("list queue", (a, b) => db.from("review_queue").select("*").eq("status", status).order("created_at").order("id").range(a, b));
      return withPhotos ? withPhotoUrls(rows) : rows;
    },
    async queueAssetIds() {
      const rows = await all<{ asset_id: string | null }>("list queue ids", (a, b) => db.from("review_queue").select("asset_id").not("asset_id", "is", null).order("id").range(a, b));
      return new Set(rows.map((r) => r.asset_id!));
    },
    async getQueue(id) {
      return must(await db.from("review_queue").select("*").eq("id", id).maybeSingle(), "get queue item");
    },
    async sourcesFor(bookId) {
      return withPhotoUrls(must(await db.from("review_queue").select("*").eq("status", "approved").eq("proposal->>_book_id", bookId).order("created_at"), "book sources"));
    },
    async insertQueue(items) {
      if (!items.length) return [];
      return must(await db.from("review_queue").insert(items).select(), "insert queue");
    },
    async updateQueue(id, patch) {
      const { photo_url: _drop, ...rest } = patch;
      return must(await db.from("review_queue").update(rest).eq("id", id).select().single(), "update queue");
    },
    async seenAssetIds() {
      const rows = must(await db.from("album_assets").select("asset_id,status"), "list album assets") as { asset_id: string; status: string }[];
      return new Set(rows.filter((r) => r.status !== "error").map((r) => r.asset_id));
    },
    async markAsset(row) {
      must(await db.from("album_assets").upsert({ ...row, seen_at: new Date().toISOString() }), "mark asset");
    },
    async getAsset(id) {
      const r = must(await db.from("album_assets").select("asset_id,kind,status,books_found,error").eq("asset_id", id).maybeSingle(), "get asset") as AssetRow | null;
      return r ?? null;
    },
    async startRun() {
      return (must(await db.from("import_runs").insert({}).select("id").single(), "start run") as { id: string }).id;
    },
    async finishRun(id, patch) {
      must(await db.from("import_runs").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", id), "finish run");
    },
    async lastRun() {
      return must(await db.from("import_runs").select("*").order("started_at", { ascending: false }).limit(1).maybeSingle(), "last run");
    },
    async saveFile(bucket, name, data, contentType) {
      const r = await db.storage.from(bucket).upload(name, data, { contentType, upsert: true });
      if (r.error) throw new Error(`Supabase upload to ${bucket} failed: ${r.error.message}`);
      return bucket === "covers" ? db.storage.from(bucket).getPublicUrl(name).data.publicUrl : name;
    },
    async readFile(bucket, name) {
      const r = await db.storage.from(bucket).download(name);
      if (r.error || !r.data) throw new Error(`Supabase download from ${bucket} failed: ${r.error?.message ?? "no data"}`);
      return Buffer.from(await r.data.arrayBuffer());
    },
  };
}

/* --------------------------- local stand-in --------------------------- */

type LocalData = { books: Book[]; review_queue: QueueItem[]; album_assets: (AssetRow & { seen_at: string })[]; import_runs: ImportRun[] };

export const LOCAL_DIR = path.join(process.cwd(), ".data");

function localStore(): Store {
  const file = path.join(LOCAL_DIR, "db.json");
  const read = async (): Promise<LocalData> => {
    try {
      return { books: [], review_queue: [], album_assets: [], import_runs: [], ...JSON.parse(await fs.readFile(file, "utf8")) };
    } catch {
      return { books: [], review_queue: [], album_assets: [], import_runs: [] };
    }
  };
  // Serialise writes so parallel requests can't clobber each other.
  let chain: Promise<unknown> = Promise.resolve();
  const change = <T>(fn: (d: LocalData) => T): Promise<T> => {
    const run = chain.then(async () => {
      const d = await read();
      const out = fn(d);
      await fs.mkdir(LOCAL_DIR, { recursive: true });
      await fs.writeFile(file + ".tmp", JSON.stringify(d, null, 1));
      await fs.rename(file + ".tmp", file);
      return out;
    });
    chain = run.catch(() => {});
    return run;
  };
  const now = () => new Date().toISOString();
  const find = <T extends { id: string }>(rows: T[], id: string, what: string): T => {
    const r = rows.find((x) => x.id === id);
    if (!r) throw new Error(`${what} ${id} not found`);
    return r;
  };
  const photoUrl = (i: QueueItem) => ({ ...i, photo_url: i.photo_path ? `/api/files/photos/${i.photo_path}` : null });
  return {
    kind: "local",
    async listBooks() {
      return (await read()).books;
    },
    insertBook: (b) =>
      change((d) => {
        const row = { ...BOOK_DEFAULTS, ...b, id: randomUUID(), created_at: now(), updated_at: now() } as Book;
        d.books.push(row);
        return row;
      }),
    updateBook: (id, patch) => change((d) => Object.assign(find(d.books, id, "book"), patch, { updated_at: now() })),
    deleteBook: (id) =>
      change((d) => {
        d.books = d.books.filter((b) => b.id !== id);
      }),
    async listQueue(status) {
      return (await read()).review_queue.filter((q) => q.status === status).map(photoUrl);
    },
    async sourcesFor(bookId) {
      return (await read()).review_queue.filter((q) => q.status === "approved" && q.proposal._book_id === bookId).map(photoUrl);
    },
    async queueAssetIds() {
      return new Set((await read()).review_queue.map((q) => q.asset_id).filter((a): a is string => !!a));
    },
    async getQueue(id) {
      return (await read()).review_queue.find((q) => q.id === id) ?? null;
    },
    insertQueue: (items) =>
      change((d) => {
        const rows = items.map((i) => ({ ...i, id: randomUUID(), status: "pending" as const, created_at: now(), reviewed_at: null }));
        d.review_queue.push(...rows);
        return rows;
      }),
    updateQueue: (id, patch) =>
      change((d) => {
        const { photo_url: _drop, ...rest } = patch;
        return Object.assign(find(d.review_queue, id, "queue item"), rest);
      }),
    async seenAssetIds() {
      return new Set((await read()).album_assets.filter((a) => a.status !== "error").map((a) => a.asset_id));
    },
    markAsset: (row) =>
      change((d) => {
        d.album_assets = d.album_assets.filter((a) => a.asset_id !== row.asset_id);
        d.album_assets.push({ ...row, seen_at: now() });
      }),
    startRun: () =>
      change((d) => {
        const id = randomUUID();
        d.import_runs.push({ id, started_at: now(), finished_at: null, ok: null, new_photos: 0, queued: 0, error: null });
        return id;
      }),
    finishRun: (id, patch) =>
      change((d) => {
        Object.assign(find(d.import_runs, id, "run"), patch, { finished_at: now() });
      }),
    async lastRun() {
      return (await read()).import_runs.at(-1) ?? null;
    },
    async getAsset(id) {
      const a = (await read()).album_assets.find((x) => x.asset_id === id);
      return a ? { asset_id: a.asset_id, kind: a.kind, status: a.status, books_found: a.books_found, error: a.error } : null;
    },
    async saveFile(bucket, name, data) {
      const dest = path.join(LOCAL_DIR, "files", bucket, name);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, data);
      return bucket === "covers" ? `/api/files/covers/${name}` : name;
    },
    readFile: (bucket, name) => fs.readFile(path.join(LOCAL_DIR, "files", bucket, name)),
  };
}
