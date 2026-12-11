export const TOPICS = [
  "Classic Fiction", "Contemporary Fiction", "Science Fiction & Fantasy", "Crime & Thriller", "Short Stories & Poetry", "Children's & Young Adult",
  "Memoir & Biography", "History & Politics", "Science & Nature", "Psychology & Self-Help", "Business & Finance",
  "Philosophy & Religion", "Health & Medicine", "Food & Drink", "Art & Photography", "Music & Film",
  "Travel & Outdoors", "Craft & Home", "Essays & Humour", "Reference & Other",
] as const;
/** Books with this topic make up the Kids shelf; every other topic is on the Adult shelf. */
export const KIDS_TOPIC = "Children's & Young Adult";
/** Topics whose books are stories, used where fiction is treated differently (spine typeface). */
export const NARRATIVE_TOPICS: readonly string[] = ["Classic Fiction", "Contemporary Fiction", "Science Fiction & Fantasy", "Crime & Thriller", "Short Stories & Poetry", "Children's & Young Adult", "Memoir & Biography", "History & Politics"];
export const FORMATS = ["print", "kindle", "audiobook"] as const;
export type Format = (typeof FORMATS)[number];
export const FORMAT_LABEL: Record<Format, string> = { print: "Print", kindle: "Kindle", audiobook: "Audiobook" };

/** read: finished. to_read: waiting to be read. owned: on the shelf with no plan to read it. */
export const STATUSES = ["read", "to_read", "owned"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { read: "Read", to_read: "To read", owned: "Own, not reading" };

export type Book = {
  id: string;
  title: string;
  author: string;
  pages: number | null;
  year_published: number | null;
  topic: string;
  formats: Format[];
  status: Status;
  year_read: number | null;
  loved: boolean;
  notes: string;
  summary: string;
  cover_path: string | null;
  cover_aspect: number | null;
  spine_color: string;
  rating: number | null;
  ratings_count: number | null;
  info_url: string | null;
  isbn: string | null;
  created_at: string;
  updated_at: string;
};

export type BookInput = Partial<Omit<Book, "id" | "created_at" | "updated_at">> & { title: string };

export type QueueItem = {
  id: string;
  status: "pending" | "approved" | "rejected";
  source: "album" | "upload" | "kindle" | "audible" | "amazon";
  asset_id: string | null;
  photo_path: string | null;
  /** Filled in when listing: a URL the signed-in admin page can show. */
  photo_url?: string | null;
  detected_title: string;
  detected_author: string;
  confidence: number | null;
  /** The book row that approving would create. `_pending` marks an imported row not yet looked up; `_bought` is its purchase year; `_book_id` is the shelf book an approved entry became or was added to. */
  proposal: BookInput & { _pending?: boolean; _bought?: number | null; _gift?: boolean; _book_id?: string };
  duplicate_of: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export type QueueInput = Omit<QueueItem, "id" | "status" | "created_at" | "reviewed_at" | "photo_url">;

export type AssetRow = {
  asset_id: string;
  kind: "photo" | "video";
  status: "processed" | "skipped_video" | "error";
  books_found: number;
  error: string | null;
};

export type ImportRun = {
  id: string;
  started_at: string;
  finished_at: string | null;
  ok: boolean | null;
  new_photos: number;
  queued: number;
  error: string | null;
};

export const BOOK_DEFAULTS = {
  author: "",
  pages: null,
  year_published: null,
  topic: "Reference & Other",
  formats: ["print"] as Format[],
  status: "read" as const,
  year_read: null,
  loved: false,
  notes: "",
  summary: "",
  cover_path: null,
  cover_aspect: null,
  spine_color: "#7a5a3a",
  rating: null,
  ratings_count: null,
  info_url: null,
  isbn: null,
};

const BOOK_KEYS = ["title", ...Object.keys(BOOK_DEFAULTS)] as (keyof BookInput)[];

/** Keep only known book columns, with light type coercion, so API input can't write stray fields. */
export function cleanBookInput(raw: Record<string, unknown>): Partial<BookInput> {
  const out: Record<string, unknown> = {};
  for (const k of BOOK_KEYS) {
    if (!(k in raw)) continue;
    const v = raw[k];
    switch (k) {
      case "pages":
      case "year_published":
      case "year_read":
      case "ratings_count":
        out[k] = v === null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v));
        break;
      case "rating":
      case "cover_aspect":
        out[k] = v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
        break;
      case "loved":
        out[k] = !!v;
        break;
      case "status":
        out[k] = STATUSES.includes(v as Status) ? v : "read";
        break;
      case "formats": {
        const f = (Array.isArray(v) ? v : []).filter((x): x is Format => FORMATS.includes(x as Format));
        out[k] = f.length ? f : ["print"];
        break;
      }
      case "spine_color":
        out[k] = typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : BOOK_DEFAULTS.spine_color;
        break;
      case "cover_path":
      case "info_url":
      case "isbn":
        out[k] = v ? String(v) : null;
        break;
      default:
        out[k] = v == null ? "" : String(v).trim();
    }
  }
  return out as Partial<BookInput>;
}
