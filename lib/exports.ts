/**
 * Reads Amazon "Request my data" export files (Kindle / digital orders, Audible library,
 * retail order history) into a plain list of books. Runs in the browser, so the export
 * itself never leaves the owner's device; only the resulting title list is sent on.
 *
 * Amazon does not document these files and changes them from time to time, so the reader
 * goes by column names rather than fixed positions, and the page lets the owner correct
 * what each file was taken to be.
 */

export type ImportSource = "kindle" | "audible" | "amazon";
export const SOURCE_LABEL: Record<ImportSource, string> = { kindle: "Kindle", audible: "Audible", amazon: "Amazon print purchases" };
export const SOURCE_FORMAT = { kindle: "kindle", audible: "audiobook", amazon: "print" } as const;

export type ImportRow = { source: ImportSource; asin: string; title: string; author: string; year: number | null; /** The order carried a gift message or recipient, so the book may have gone to someone else. */ gift?: boolean };
export type ParsedFile = { name: string; guess: ImportSource | null; rows: Omit<ImportRow, "source">[]; total: number; note: string };

/** RFC 4180 CSV to objects keyed by lower-case alphanumeric header ("Product Name" becomes "productname"). */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") out.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  if (!out.length) return { headers: [], rows: [] };
  const headers = out[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return { headers, rows: out.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()]))) };
}

const first = (r: Record<string, string>, keys: string[]) => { for (const k of keys) if (r[k] && r[k].toLowerCase() !== "not available") return r[k]; return ""; };
const ISBN10 = /^\d{9}[\dXx]$/;

/** Strip the edition and series clutter Amazon adds to titles. */
export function cleanTitle(raw: string) {
  let t = raw.replace(/\s+/g, " ").trim();
  t = t.replace(/\s*[\[(][^\])]*(edition|book \d+|volume \d+|vol\. ?\d+|series|trilogy|unabridged|kindle|novel|audiobook|#\d+)[^\])]*[\])]/gi, "");
  t = t.replace(/\s*[-–—:,]\s*(kindle edition|unabridged|audiobook|a novel|a memoir|paperback|hardcover)\s*$/gi, "");
  return t.trim();
}

/** Work out what an export file is from its name and columns, and pull the book rows out of it. */
export function readExportFile(name: string, text: string): ParsedFile {
  const { headers, rows } = parseCsv(text);
  const has = (k: string) => headers.includes(k), lower = name.toLowerCase();
  const titled = has("title") || has("productname") || has("itemname");
  if (!has("asin") || !titled) return { name, guess: null, rows: [], total: rows.length, note: "No ASIN and title columns, so nothing to import." };

  let guess: ImportSource;
  if (lower.includes("audible")) guess = "audible";
  else if (lower.includes("digital") || lower.includes("kindle")) guess = "kindle";
  else if (lower.includes("retail") || lower.includes("orderhistory") || has("shippingaddress") || has("shipmentstatus")) guess = "amazon";
  else guess = rows.filter((r) => ISBN10.test(r.asin)).length > rows.length / 2 ? "amazon" : "kindle";
  if (guess === "audible" && (has("eventduration") || has("listeningmode"))) return { name, guess: null, rows: [], total: rows.length, note: "Audible listening log, not the library list." };

  const seen = new Set<string>();
  const out: ParsedFile["rows"] = [];
  let notBooks = 0;
  for (const r of rows) {
    const asin = r.asin.trim(), title = cleanTitle(first(r, ["title", "productname", "itemname"]));
    if (!asin || !title || seen.has(asin)) continue;
    const kind = first(r, ["productcategory", "category", "department", "bindingtype", "binding", "contenttype", "producttype", "itemtype"]).toLowerCase();
    // Physical books are the Amazon products whose ASIN is an ISBN-10; everything else in an order history is not a book.
    // Colouring pads and the like are sold as "Paperback" without an ISBN; ISBN-coded toys, maps and card decks are not books either.
    if (guess === "amazon" && (!ISBN10.test(asin) || /toy|map|cards|game|calendar|gift certificate/.test(kind))) { notBooks++; continue; }
    if (guess !== "amazon" && /music|video|movie|tv|app|game|software|subscription|magazine|newspaper/.test(kind)) { notBooks++; continue; }
    if (first(r, ["isdeleted"]).toLowerCase() === "true" || /cancel|return|refund/.test(first(r, ["orderstatus", "shipmentstatus"]).toLowerCase())) continue;
    seen.add(asin);
    const y = /(19|20)\d\d/.exec(first(r, ["orderdate", "dateadded", "purchasedate", "fulfilleddate", "date"]));
    const gift = guess === "amazon" && !!(first(r, ["giftmessage"]) || first(r, ["giftrecipientcontact"]));
    out.push({ asin, title, author: first(r, ["author", "authors", "authorname", "contributor"]), year: y ? Number(y[0]) : null, ...(gift ? { gift } : {}) });
  }
  return { name, guess, rows: out, total: rows.length, note: notBooks ? `${notBooks} rows skipped as not books.` : "" };
}

/** Which files inside the export zip are worth opening. */
export const wantedInZip = (path: string) =>
  /\.csv$/i.test(path) &&
  /(audible[^/]*librar|audible[^/]*purchase|retail\.orderhistory|retail[^/]*order|(^|\/)order history|digital[ ._-]?items|digital-ordering|digital\.orders|digital content orders|kindle[^/]*(librar|order|purchase))/i.test(path) &&
  !/(return|refund|payment|listening|session|reading)/i.test(path);
