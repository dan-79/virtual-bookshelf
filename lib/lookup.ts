import sharp from "sharp";
import type { BookInput } from "./types";

/** Look a book up on Open Library and Google Books and merge the two into one proposal. */

const UA = { "User-Agent": "personal-bookshelf/1.0" };

async function getJson(url: string): Promise<any | null> {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s*[:(\u2014\u2013].*$/, (m, i) => (i > 3 ? "" : m)) // drop subtitles
    .replace(/&/g, "and")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/^(the|a|an) /, "")
    .replace(/\s+/g, " ")
    .trim();
const NOT_NAMES = new Set(["md", "phd", "dr", "jr", "sr", "the", "and", "by", "with", "editor", "ed", "inc", "ii", "iii"]);
const nameWords = (a: string) => norm(a).split(" ").filter((w) => w.length > 1 && !NOT_NAMES.has(w));

/** Same author? Catalogues spell names loosely ("Harvey Karp Md" / "MD Harvey Karp"), so compare the words, not the string. */
function sameAuthor(a: string, b: string) {
  const x = nameWords(a.split(/,| and | & |;/)[0]), y = nameWords(b.split(/,| and | & |;/)[0]);
  if (!x.length || !y.length) return true;
  if (x[x.length - 1] === y[y.length - 1]) return true;
  const shared = x.filter((w) => y.includes(w)).length;
  return shared >= 2 || shared === Math.min(x.length, y.length);
}

/** Same book? Titles match after normalising and, when both have an author, the authors match too. */
export function sameBook(a: { title: string; author?: string }, b: { title: string; author?: string }) {
  if (norm(a.title) !== norm(b.title)) return false;
  return !a.author || !b.author || sameAuthor(a.author, b.author);
}

/** A first guess at a topic from catalogue subjects, for books added by hand. The owner can change it. */
export function guessTopic(subjects: string[]): string {
  const s = subjects.join(" | ").toLowerCase();
  const count = (...w: string[]) => w.reduce((n, x) => n + s.split(x).length - 1, 0);
  const fiction = !(s.includes("nonfiction") || s.includes("non-fiction")) && count("fiction", "novel") > 0;
  const scores: [string, number][] = [
    ["Children's & Young Adult", count("juvenile", "children", "young adult", "picture book")],
    ["Science Fiction & Fantasy", fiction ? count("science fiction", "fantasy", "dystopia", "magic") : 0],
    ["Crime & Thriller", fiction ? count("mystery", "detective", "thriller", "crime", "suspense") : 0],
    ["Short Stories & Poetry", count("short stories", "poetry", "poems")],
    ["Classic Fiction", fiction ? count("classic") : 0],
    ["Contemporary Fiction", fiction ? 1 + count("literary", "domestic fiction", "psychological fiction") : 0],
    ["Memoir & Biography", count("autobiograph", "memoir", "biograph")],
    ["History & Politics", count("history", "war", "civilization", "politic", "government")],
    ["Science & Nature", count("science", "physics", "biology", "mathemat", "nature", "astronomy", "evolution")],
    ["Psychology & Self-Help", count("psycholog", "self-help", "self help", "happiness", "habit", "parenting")],
    ["Business & Finance", count("business", "econom", "management", "entrepreneur", "leadership", "finance", "investing")],
    ["Philosophy & Religion", count("philosoph", "religio", "buddhis", "spiritual", "bible", "ethics")],
    ["Health & Medicine", count("medicine", "health", "acupuncture", "nutrition", "diet", "fitness")],
    ["Food & Drink", count("cooking", "cookbook", "wine", "cocktail", "food")],
    ["Art & Photography", count("photograph", "art ", "arts", "design", "architecture", "painting")],
    ["Music & Film", count("music", "film", "cinema", "musician", "motion picture")],
    ["Travel & Outdoors", count("travel", "guidebook", "hiking", "sailing", "outdoor", "description and travel")],
    ["Craft & Home", count("woodwork", "craft", "gardening", "building", "handicraft", "furniture")],
    ["Essays & Humour", count("essays", "humor", "humour", "comic")],
  ];
  const best = scores.sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : "Reference & Other";
}

function trimSummary(text: string) {
  const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (plain.length <= 320) return plain;
  const cut = plain.slice(0, 320);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return stop > 120 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…";
}

const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
/** Drop the subtitle and fix catalogue-style casing ("The power broker" becomes "The Power Broker"). */
function tidyTitle(raw: string) {
  const main = raw.replace(/\s*[:(].*$/, (m, i) => (i > 3 ? "" : m)).trim();
  const words = main.split(" ");
  if (words.length < 2 || words.slice(1).some((w) => /^[A-Z]/.test(w) && !SMALL.has(w.toLowerCase()))) return main;
  return words.map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/** ISBN-13 (978 prefix) to ISBN-10. */
function isbn10(n: string) {
  const body = n.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(body[i]);
  const check = (11 - (sum % 11)) % 11;
  return body + (check === 10 ? "X" : String(check));
}

export type Lookup = { found: boolean; proposal: BookInput; coverUrls: string[]; /** How many of the first cover sources are known to be an English edition. */ english: number };

/**
 * Look a book up. With `isbn` the catalogue is asked for that exact edition, which is far
 * more reliable than a title when one is known (an Amazon print order carries it).
 */
export async function lookupBook(title: string, author = "", isbn = ""): Promise<Lookup> {
  // lang=en makes Open Library pick an English edition of each work, so the cover is not a translation's.
  const q = new URLSearchParams({ title, limit: "10", lang: "en", fields: "key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject,isbn,ratings_average,ratings_count,readinglog_count,editions,editions.cover_i,editions.isbn,editions.language" });
  if (author) q.set("author", author);
  if (isbn) { q.delete("title"); q.delete("author"); q.set("isbn", isbn); }
  // Google Books works without a key but shares a small anonymous quota, so a key is used when one is set.
  const gkey = process.env.GOOGLE_BOOKS_API_KEY ? `&key=${process.env.GOOGLE_BOOKS_API_KEY}` : "";
  const gq = encodeURIComponent(isbn ? `isbn:${isbn}` : `intitle:${title}` + (author ? ` inauthor:${author}` : ""));
  const [ol, gb] = await Promise.all([
    getJson(`https://openlibrary.org/search.json?${q}`),
    getJson(`https://www.googleapis.com/books/v1/volumes?q=${gq}&maxResults=5&printType=books${gkey}`),
  ]);
  const want = { title, author };
  const olDocs: any[] = ol?.docs ?? [];
  const olMatches = olDocs.filter((d) => sameBook(want, { title: d.title ?? "", author: d.author_name?.[0] }));
  // With no author to go on, several books can share a title (and study guides copy famous ones), so take the most widely read.
  const o = isbn ? olDocs[0] : (author ? olMatches[0] : [...olMatches].sort((a, b) => (b.readinglog_count ?? 0) - (a.readinglog_count ?? 0))[0]) ?? olDocs[0];
  const gItems: any[] = (gb?.items ?? []).map((i: any) => ({ id: i.id, ...i.volumeInfo }));
  const wantG = { title, author: author || o?.author_name?.[0] || "" };
  const g = gItems.find((v) => sameBook(wantG, { title: v.title ?? "", author: v.authors?.[0] })) ?? (o ? undefined : gItems[0]);

  let summary = g?.description ? trimSummary(g.description) : "";
  if (!summary && o?.key) {
    const work = await getJson(`https://openlibrary.org${o.key}.json`);
    const d = typeof work?.description === "string" ? work.description : work?.description?.value;
    if (d) summary = trimSummary(String(d).split(/\n\s*(-{3,}|\(\[source|Contains:|\*\*)/)[0]);
  }
  const edition = (o?.editions?.docs ?? []).find((e: any) => (e.language ?? []).includes("eng"));
  const editionIsbns: string[] = (edition?.isbn ?? []).filter((x: string) => /^978\d{10}$/.test(x));
  const isbns: string[] = [...new Set([...editionIsbns, ...(edition ? [] : (o?.isbn ?? []).filter((x: string) => /^978\d{10}$/.test(x)))])].slice(0, 4);
  const proposal: BookInput = {
    title: tidyTitle(g?.title ?? o?.title ?? title),
    author: o?.author_name?.[0] ?? g?.authors?.[0] ?? author,
    pages: o?.number_of_pages_median ?? g?.pageCount ?? null,
    year_published: o?.first_publish_year ?? (g?.publishedDate ? Number(String(g.publishedDate).slice(0, 4)) || null : null),
    topic: guessTopic([...(o?.subject ?? []).slice(0, 15), ...(g?.categories ?? [])]),
    summary,
    rating: o?.ratings_average ? Math.round(o.ratings_average * 10) / 10 : g?.averageRating ?? null,
    ratings_count: o?.ratings_count ?? g?.ratingsCount ?? null,
    info_url: o?.key ? `https://openlibrary.org${o.key}` : g?.id ? `https://books.google.com/books?id=${g.id}` : null,
    isbn: isbns[0] ?? null,
  };
  // Cover sources in order: Open Library, then Google Books (by volume when the search answered, by ISBN otherwise).
  const coverUrls: string[] = [];
  if (edition?.cover_i) coverUrls.push(`https://covers.openlibrary.org/b/id/${edition.cover_i}-L.jpg`);
  for (const n of editionIsbns.slice(0, 2)) coverUrls.push(`https://m.media-amazon.com/images/P/${isbn10(n)}.01._SCLZZZZZZZ_.jpg`);
  if (o?.cover_i && o.cover_i !== edition?.cover_i) coverUrls.push(`https://covers.openlibrary.org/b/id/${o.cover_i}-L.jpg`);
  if (g?.id && g.imageLinks) coverUrls.push(`https://books.google.com/books/content?id=${g.id}&printsec=frontcover&img=1&zoom=0`, `https://books.google.com/books/content?id=${g.id}&printsec=frontcover&img=1&zoom=1`);
  // Amazon's product image, addressed by ISBN-10, is the most reliable source for mainstream print books.
  for (const n of isbns) coverUrls.push(`https://m.media-amazon.com/images/P/${isbn10(n)}.01._SCLZZZZZZZ_.jpg`);
  for (const n of isbns) coverUrls.push(`https://books.google.com/books/content?vid=ISBN${n}&printsec=frontcover&img=1&zoom=1`);
  if (isbn && /^\d{9}[\dXx]$/.test(isbn)) coverUrls.unshift(`https://m.media-amazon.com/images/P/${isbn.toUpperCase()}.01._SCLZZZZZZZ_.jpg`);
  return { found: !!(o || g), proposal, coverUrls, english: (edition?.cover_i ? 1 : 0) + Math.min(2, editionIsbns.length) };
}

export type Cover = { jpeg: Buffer; aspect: number; spineColor: string };

/** Turn any image into a stored cover: upright, at most 1000px tall, with its left-edge colour for the spine. */
export async function prepareCover(input: Buffer): Promise<Cover> {
  const img = sharp(input).rotate().resize({ height: 1000, withoutEnlargement: true });
  const { data, info } = await img.jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
  const strip = Math.max(2, Math.round(info.width * 0.06));
  const s = await sharp(data).extract({ left: 0, top: 0, width: strip, height: info.height }).stats();
  const hex = "#" + s.channels.slice(0, 3).map((c) => Math.round(c.mean).toString(16).padStart(2, "0")).join("");
  return { jpeg: data, aspect: info.width / info.height, spineColor: hex };
}

/**
 * Is this a stand-in rather than a cover? Catches blank tiles and Google Books'
 * "image not available" tile, which is light grey lettering on white.
 */
export async function isPlaceholder(buf: Buffer) {
  const st = await sharp(buf).stats();
  const ch = st.channels.slice(0, 3);
  if (ch.every((c) => c.stdev < 4)) return true; // a flat tile; a dark, low-contrast cover is still a cover
  const grey = Math.max(...ch.map((c) => c.mean)) - Math.min(...ch.map((c) => c.mean)) < 3;
  return grey && ch.every((c) => c.mean > 215 && c.stdev < 70) && st.dominant.r > 245 && st.dominant.g > 245 && st.dominant.b > 245;
}

/** Try each source and keep the sharpest real cover. Open Library covers vary a lot, so Google Books is the second source. */
export async function fetchBestCover(urls: string[]): Promise<Cover | null> {
  let best: { buf: Buffer; h: number } | null = null;
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      const m = await sharp(buf).metadata();
      const w = m.width ?? 0;
      const h = m.height ?? 0;
      // Skip placeholders: tiny images and Google's grey "image not available" tile.
      if (h < 180 || w / h > 1.6 || w / h < 0.45) continue; // upright, square and landscape books all pass; banners and strips do not
      if (await isPlaceholder(buf)) continue;
      if (!best || h > best.h * 1.15) best = { buf, h };
      if (best.h >= 600) break;
    } catch {
      /* try the next source */
    }
  }
  return best ? prepareCover(best.buf) : null;
}
