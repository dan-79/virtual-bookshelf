"use client";

import { useEffect, useRef, useState } from "react";
import { OWNER_NAME } from "@/lib/site";
import { FORMAT_LABEL, KIDS_TOPIC, TOPICS, type Book } from "@/lib/types";

type Props = { book: Book; isAdmin: boolean; onClose: () => void; onPatch: (fields: Partial<Book>) => void };

export default function BookCard({ book, isAdmin, onClose, onPatch }: Props) {
  const read = book.status === "read";
  const [notes, setNotes] = useState(book.notes);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveNotes = (v: string) => {
    setNotes(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onPatch({ notes: v }), 700);
  };
  // The Kids shelf is one topic; a book going back to the Adult shelf needs a topic picked before anything is saved.
  const kids = book.topic === KIDS_TOPIC;
  const [toAdult, setToAdult] = useState(false);
  const adultTopics = [...(TOPICS as readonly string[]).filter((t) => t !== KIDS_TOPIC), ...(kids || !book.topic || (TOPICS as readonly string[]).includes(book.topic) ? [] : [book.topic])];
  const meta = [book.author, book.year_published, book.pages ? `${book.pages} pages` : null, book.topic, read ? (book.year_read ? `read ${book.year_read}` : "read") : book.status === "owned" ? "on the shelf, not read" : "waiting to be read"].filter(Boolean).join(" · ");
  // Links, in order: the book's own Wikipedia article when there is one, Amazon, then the catalogue entry.
  const [wiki, setWiki] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    findWikipedia(book.title, book.author).then((u) => { if (live) setWiki(u); });
    return () => { live = false; };
  }, [book.title, book.author]);
  const amazon = book.isbn && /^978\d{10}$/.test(book.isbn)
    ? `https://www.amazon.com/dp/${isbn10(book.isbn)}`
    : `https://www.amazon.com/s?i=stripbooks&k=${encodeURIComponent(`${book.title} ${book.author}`.trim())}`;
  const source = book.info_url?.includes("openlibrary.org") ? "Open Library" : book.info_url?.includes("google.") ? "Google Books" : "More about this book";

  return (
    <aside className="card" role="dialog" aria-labelledby="d-title">
      <button className="x" onClick={onClose} aria-label="Put the book back">×</button>
      <h2 id="d-title">{book.title}{book.loved && <span aria-label="Loved" style={{ color: "var(--love)" }}> ♥</span>}</h2>
      <p className="meta">{meta}</p>
      {!isAdmin && book.notes && <p className="mine"><small>{OWNER_NAME ? `${OWNER_NAME}’s notes` : "Notes"}</small>{book.notes}</p>}
      {book.summary && <p>{book.summary}</p>}
      <div className="chips">{book.formats.map((f) => <span key={f} className="chip">{FORMAT_LABEL[f]}</span>)}</div>
      {book.rating ? <p className="out meta">Readers rate it {book.rating.toFixed(1)} / 5{book.ratings_count ? ` (${book.ratings_count.toLocaleString("en-US")})` : ""}.</p> : null}
      <p className="links">
        {wiki && <a href={wiki} target="_blank" rel="noreferrer">Wikipedia ↗</a>}
        <a href={amazon} target="_blank" rel="noreferrer">View on Amazon ↗</a>
        {book.info_url && <a href={book.info_url} target="_blank" rel="noreferrer">{source} ↗</a>}
      </p>
      {isAdmin && (
        <fieldset>
          <legend>Your controls (only you see these)</legend>
          <div className="row">
            <button className="btn" aria-pressed={read} onClick={() => !read && onPatch({ status: "read", year_read: new Date().getFullYear() })}>Read</button>
            <button className="btn" aria-pressed={book.status === "to_read"} onClick={() => book.status !== "to_read" && onPatch({ status: "to_read", year_read: null })}>Want to read</button>
            <button className="btn" aria-pressed={book.status === "owned"} onClick={() => book.status !== "owned" && onPatch({ status: "owned", year_read: null })}>Own, not reading</button>
            <button className="btn" aria-pressed={book.loved} onClick={() => onPatch({ loved: !book.loved })}>♥ Loved it</button>
          </div>
          {read && (
            <div className="row">
              <label htmlFor="d-year">Year read</label>
              <input id="d-year" type="number" min={1950} max={2100} style={{ width: "6em" }} defaultValue={book.year_read ?? ""}
                onChange={(e) => { const v = +e.target.value; if (v >= 1950 && v <= 2100) onPatch({ year_read: v }); }} />
            </div>
          )}
          <div className="row">
            <span>Shelf</span>
            <button className="btn" aria-pressed={!kids || toAdult} onClick={() => kids && setToAdult(true)}>Adult</button>
            <button className="btn" aria-pressed={kids && !toAdult} onClick={() => { setToAdult(false); if (!kids) onPatch({ topic: KIDS_TOPIC }); }}>Kids</button>
          </div>
          {(!kids || toAdult) && (
            <div className="row">
              <label htmlFor="d-topic">Topic</label>
              <select id="d-topic" value={kids ? "" : book.topic ?? ""} onChange={(e) => { if (e.target.value) onPatch({ topic: e.target.value }); }}>
                {(kids || !book.topic) && <option value="">Choose a topic…</option>}
                {adultTopics.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          )}
          <label htmlFor="d-notes">Notes</label>
          <textarea id="d-notes" placeholder="What stuck with you?" value={notes} onChange={(e) => saveNotes(e.target.value)} />
        </fieldset>
      )}
    </aside>
  );
}

function isbn10(n: string) {
  const body = n.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(body[i]);
  const check = (11 - (sum % 11)) % 11;
  return body + (check === 10 ? "X" : String(check));
}

const plain = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s*[:(].*$/, "").replace(/&/g, "and").replace(/[^a-z0-9 ]/g, " ").replace(/^(the|a|an) /, "").replace(/\s+/g, " ").trim();

/**
 * The English Wikipedia article about this book, or null. Only a result whose title is the
 * book's title and which mentions the author (or is marked as a book) counts, so a film or
 * an unrelated subject of the same name is not linked by mistake.
 */
async function findWikipedia(title: string, author: string): Promise<string | null> {
  try {
    const surname = author.trim().split(" ").pop()?.toLowerCase() ?? "";
    const q = encodeURIComponent(`${title} ${author} book`);
    const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=6&format=json&origin=*`);
    if (!r.ok) return null;
    const hits: { title: string; snippet: string }[] = (await r.json())?.query?.search ?? [];
    const want = plain(title);
    const hit = hits.find((h) => {
      const tag = (/\(([^)]*)\)\s*$/.exec(h.title)?.[1] ?? "").toLowerCase();
      if (plain(h.title) !== want || /film|album|song|tv|series|band|disambiguation/.test(tag)) return false;
      return /novel|book|memoir|play|poem|collection|essay/.test(tag) || (!!surname && (h.snippet.toLowerCase().includes(surname) || tag.includes(surname)));
    });
    return hit ? `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}` : null;
  } catch {
    return null;
  }
}
