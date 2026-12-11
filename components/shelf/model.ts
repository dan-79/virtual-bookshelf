import { TOPICS, type Book } from "@/lib/types";

/** The shelf's view of a book: the database row plus the drawn dimensions and colour, as in the prototype. */
export type ShelfBook = {
  id: string;
  book: Book;
  t: string;
  a: string;
  p: number;
  topic: string;
  read: boolean;
  status: Book["status"];
  ry: number | null;
  loved: boolean;
  h: number;
  s: number;
  l: number;
  th: number; // thickness
  hh: number; // height
  dd: number; // depth
  j: number; // 0..1 jitter
  /** Changes whenever the mesh or its spine needs redrawing. */
  key: string;
};

export type Lens = "author" | "published" | "topic";
export const LENSES: [Lens, string][] = [
  ["author", "Author"],
  ["published", "Year published"],
  ["topic", "Topic"],
];

export const hash = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);
export const sur = (a: string) => a.trim().split(" ").pop() ?? "";

export function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = parseInt(m ? m[1] : "7a5a3a", 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function toShelf(book: Book): ShelfBook {
  const [h, s, l] = hexToHsl(book.spine_color);
  const t = book.title, a = book.author || "Unknown", p = book.pages || 300;
  const th = Math.min(0.8, Math.max(0.26, p / 1100));
  const hh = 2 + (hash(a + t) % 50) / 100;
  const dd = book.cover_aspect ? hh * Math.min(0.78, Math.max(0.6, book.cover_aspect)) : 1.45 + (hash(t) % 25) / 100;
  return {
    id: book.id, book, t, a, p, topic: book.topic, read: book.status === "read", status: book.status, ry: book.year_read, loved: book.loved,
    h, s, l, th, hh, dd, j: (hash(t + a) % 100) / 100,
    key: [t, a, book.spine_color, book.loved, th, hh, dd.toFixed(3)].join("|"),
  };
}

export const D = 2.2, B = 0.12, INNER = 3.0, PITCH = INNER + B, SIDE = 0.12, FOV = 30, TAN = Math.tan((FOV * Math.PI) / 360);

export type Target = { x: number; y: number; z: number; ry: number; rz: number };
export type Box = { w: number; h: number; d: number; x: number; y: number; z: number; m: "line" };
export type Layout = {
  W: number;
  H: number;
  targets: Map<string, Target>;
  /** Order index used to stagger the move. */
  order: Map<string, number>;
  boxes: Box[];
  labels: { t: string; x: number; y: number; z: number }[];
  /** Books row by row, left to right, for moving between them with the arrow keys. */
  rows: { id: string; x: number }[][];
};

type Item = ShelfBook | { label: string };

function arrange(books: ShelfBook[], lens: Lens, then: Lens): Item[] {
  const key: Record<Lens, (b: ShelfBook) => string | number> = {
    author: (b) => sur(b.a).toLowerCase(),
    published: (b) => -(b.book.year_published ?? -9999), // newest first, unknown years last
    topic: (b) => { const i = (TOPICS as readonly string[]).indexOf(b.topic); return i < 0 ? 999 : i; },
  };
  const cmp = (k: (b: ShelfBook) => string | number) => (x: ShelfBook, y: ShelfBook) => (k(x) < k(y) ? -1 : k(x) > k(y) ? 1 : 0);
  const title = cmp((b) => b.t.toLowerCase());
  // Order: the first choice, then the second, then author and title so the result is always stable.
  const order = [lens, then, "author" as Lens].filter((l, i, a) => a.indexOf(l) === i).map((l) => cmp(key[l]));
  const r = books.filter((b) => b.read).sort((x, y) => { for (const c of order) { const d = c(x, y); if (d) return d; } return title(x, y); });
  if (lens === "author") return r;
  // Year published and topic also divide the shelf into labelled sections.
  const label = lens === "topic"
    ? (b: ShelfBook) => b.topic
    : (b: ShelfBook) => { const y = b.book.year_published; return !y ? "Year unknown" : y < 1900 ? "Before 1900" : `${Math.floor(y / 10) * 10}s`; };
  const out: Item[] = [];
  let last = "";
  for (const b of r) { const l = label(b); if (l !== last) { out.push({ label: l }); last = l; } out.push(b); }
  return out;
}

export function computeLayout(books: ShelfBook[], lens: Lens, then: Lens, W: number): Layout {
  // Books owned but not being read stand together at the end, whatever the arrangement.
  const owned = books.filter((b) => b.status === "owned").sort((a, b) => (sur(a.a) + a.t).toLowerCase().localeCompare((sur(b.a) + b.t).toLowerCase()));
  const items: Item[] = [...arrange(books, lens, then), ...(owned.length ? [{ label: "Not read" }, ...owned] : [])], Lx = -W / 2 + 0.12, Rx = W / 2 - 0.12;
  const place: [ShelfBook, number, number][] = [], ends: [number, number][] = [], lab: { t: string; x: number; row: number }[] = [];
  let x = Lx, row = 0;
  items.forEach((it) => {
    if ("label" in it) {
      // A section always starts a new row and opens with its name set vertically, like a slim divider.
      if (x > Lx) { x = Lx; row++; }
      lab.push({ t: it.label, x, row });
      x += LABEL_W;
      return;
    }
    if (x + it.th > Rx) { x = Lx; row++; }
    place.push([it, x + it.th / 2, row]);
    x += it.th + 0.012;
  });
  const want = books.filter((b) => b.status === "to_read").sort((a, b) => b.p - a.p);
  const per = Math.max(1, Math.floor((W - 0.3 - LABEL_W) / 2.8)), pr0 = place.length ? row + 1 : 0, stacks = Math.ceil(want.length / 4);
  if (want.length) lab.push({ t: "To read", x: Lx, row: pr0 });
  const R = Math.max(1, pr0 + Math.ceil(stacks / per)), H = R * PITCH + B;
  const surf = (r: number) => H / 2 - (r + 1) * PITCH;

  const targets = new Map<string, Target>(), order = new Map<string, number>(), rows: { id: string; x: number }[][] = [];
  const inRow = (r: number, id: string, px: number) => { (rows[r] ??= []).push({ id, x: px }); };
  place.forEach(([b, px, r], i) => {
    targets.set(b.id, { x: px, y: surf(r) + b.hh / 2, z: D / 2 - b.dd / 2 - 0.1 - b.j * 0.14, ry: 0, rz: 0 });
    order.set(b.id, i);
    inRow(r, b.id, px);
  });
  const acc: Record<number, number> = {};
  want.forEach((b, i) => {
    const s = Math.floor(i / 4), r = pr0 + Math.floor(s / per), sc = s % per;
    acc[s] = acc[s] || 0;
    targets.set(b.id, { x: Lx + LABEL_W + 0.3 + sc * 2.8 + 1.25 + (b.j - 0.5) * 0.16, y: surf(r) + acc[s] + b.th / 2, z: D / 2 - b.dd / 2 - 0.12 - b.j * 0.1, ry: (b.j - 0.5) * 0.16, rz: Math.PI / 2 });
    acc[s] += b.th;
    order.set(b.id, i * 1.6);
    inRow(r, b.id, targets.get(b.id)!.x);
  });

  // No bookcase and no shelves: books hang in the dark, and section names stand among them.
  const boxes: Box[] = [];
  return { W, H, targets, order, boxes, rows: Array.from(rows, (r) => r ?? []), labels: lab.map((l) => ({ t: l.t, x: l.x + LABEL_W / 2 - 0.05, y: surf(l.row) + 1.12, z: D / 2 - 0.3 })) };
}

/** Shelf width in world units for a given stage width in pixels. */
// Phones and tablets keep their fixed widths; from there the case grows with the window so books stay the same size on screen.
/** Width a section's vertical name takes in a row. */
export const LABEL_W = 0.5;

export const widthFor = (cw: number) => (cw < 560 ? 4.3 : cw < 860 ? 6.6 : Math.max(9, Math.round((cw / 106 - (SIDE * 2 + 0.9)) * 2) / 2));
