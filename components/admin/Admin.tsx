"use client";

import { useEffect, useRef, useState } from "react";
import { FORMATS, FORMAT_LABEL, STATUSES, STATUS_LABEL, type Status, type Book, type BookInput, type Format, type ImportRun, type QueueItem } from "@/lib/types";
import BookFields from "./BookFields";
import Imports from "./Imports";
import { SOURCE_FORMAT, SOURCE_LABEL, type ImportSource } from "@/lib/exports";

type Tab = "review" | "add" | "photos" | "imports" | "library";
type Props = { initialBooks: Book[]; initialQueue: QueueItem[]; initialRun: ImportRun | null; canReadPhotos: boolean; storeKind: "supabase" | "local" };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    // The host answers these itself, before the app runs, so there is no message from the app to show.
    const host = r.status === 413 ? "That file is too large to upload in one go." : r.status === 502 || r.status === 504 ? "The server ran out of time before it finished. Nothing was lost; try again, or with fewer photos." : "";
    throw new Error(body.error || host || `Request failed (${r.status})`);
  }
  return body as T;
}

/** Ask `check` every few seconds until it returns something, or give up after `minutes` and return null. */
async function waitFor<T>(check: () => Promise<T | null>, minutes = 14): Promise<T | null> {
  for (const end = Date.now() + minutes * 60000; Date.now() < end; ) {
    await new Promise((r) => setTimeout(r, 4000));
    // A dropped connection while waiting is not the job failing: keep asking.
    const got = await check().catch(() => null);
    if (got) return got;
  }
  return null;
}

/**
 * Phone photos are bigger than the host accepts in one upload (it refuses them with a 413).
 * The server keeps at most 2000 px of a photo anyway, so scale it down in the browser first.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.size < 1.5e6) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.88));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file; // a format this browser cannot open: send it as it is
  }
}
const json = (method: string, data: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const Thumb = ({ b }: { b: BookInput }) =>
  b.cover_path ? <img className="cover" src={b.cover_path} alt="" loading="lazy" /> : <div className="swatch" style={{ background: b.spine_color ?? "#7a5a3a" }} />;

export default function Admin({ initialBooks, initialQueue, initialRun, canReadPhotos, storeKind }: Props) {
  const [tab, setTab] = useState<Tab>(initialQueue.length ? "review" : "add");
  const [books, setBooks] = useState(initialBooks);
  const [queue, setQueue] = useState(initialQueue);
  const [run, setRun] = useState(initialRun);

  const refreshQueue = async () => {
    const d = await api<{ items: QueueItem[]; lastRun: ImportRun | null }>("/api/queue");
    setQueue(d.items); setRun(d.lastRun);
  };
  const logout = async () => { await fetch("/api/logout", { method: "POST" }); location.href = "/"; };

  return (
    <main className="admin">
      <header>
        <div>
          <h1>Manage books</h1>
          <p className="stats">{books.length} on the shelf · {queue.filter((q) => !q.proposal._pending).length} waiting for review</p>
        </div>
        <div className="row">
          <a className="btn" href="/">View shelf</a>
          <button className="btn" onClick={logout}>Sign out</button>
        </div>
      </header>
      {storeKind === "local" && <p className="msg">Using the local stand-in store on this computer. Add the Supabase settings to .env.local to use the real database.</p>}
      <nav className="tabs" aria-label="Sections">
        {([["review", `Review (${queue.filter((q) => !q.proposal._pending).length})`], ["add", "Add a book"], ["photos", "Photos"], ["imports", "Kindle & Audible"], ["library", "Library"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} className="btn" aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>
      {tab === "review" && <Review queue={queue} run={run} canReadPhotos={canReadPhotos} refresh={refreshQueue}
        onDone={(id, book) => { setQueue((q) => q.filter((i) => i.id !== id)); if (book) setBooks((b) => (b.some((x) => x.id === book.id) ? b.map((x) => (x.id === book.id ? book : x)) : [...b, book])); }} />}
      {tab === "add" && <AddBook onAdded={(b) => setBooks((bs) => [...bs, b])} />}
      {tab === "photos" && <Photos books={books} canReadPhotos={canReadPhotos} onQueued={refreshQueue} onBook={(b) => setBooks((bs) => bs.map((x) => (x.id === b.id ? b : x)))} />}
      {tab === "imports" && <Imports waiting={queue.filter((q) => q.proposal._pending).length} refresh={refreshQueue} />}
      {tab === "library" && <Library books={books} onChange={(b) => setBooks((bs) => bs.map((x) => (x.id === b.id ? b : x)))} onDelete={(id) => setBooks((bs) => bs.filter((x) => x.id !== id))} />}
    </main>
  );
}

/* ------------------------------ review queue ------------------------------ */

function Review({ queue, run, canReadPhotos, refresh, onDone }: { queue: QueueItem[]; run: ImportRun | null; canReadPhotos: boolean; refresh: () => Promise<void>; onDone: (id: string, book?: Book) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [shown, setShown] = useState(4);
  const check = async () => {
    setBusy(true); setMsg({ text: "Checking the shared album. Reading each new photo takes up to a minute." });
    try {
      const r = await api<{ processed: number; queued: number; remaining: number; skippedVideos: number; errors: string[] } | { started: true; before: string | null }>("/api/import?limit=3", { method: "POST" });
      if ("started" in r) {
        // The live site reads the album in the background; watch for the run it starts to finish.
        setMsg({ text: "Reading the shared album in the background. This can take several minutes; new books appear below when it is done." });
        const done = await waitFor(async () => { const d = await api<{ lastRun: ImportRun | null }>("/api/queue"); return d.lastRun && d.lastRun.id !== r.before && d.lastRun.finished_at ? d.lastRun : null; });
        setMsg(!done ? { text: "Still reading. New books will appear here when it finishes; come back in a few minutes." }
          : done.ok ? { text: `Found ${done.new_photos} new photo${done.new_photos === 1 ? "" : "s"} and queued ${done.queued} book${done.queued === 1 ? "" : "s"}.` }
          : null);
      } else setMsg({
        text: `Read ${r.processed} new photo${r.processed === 1 ? "" : "s"} and queued ${r.queued} book${r.queued === 1 ? "" : "s"}.` +
          (r.remaining ? ` ${r.remaining} more photo${r.remaining === 1 ? "" : "s"} still to read: press again, or leave them to the nightly run.` : "") +
          (r.errors.length ? ` ${r.errors.length} photo(s) failed and will be retried.` : ""),
        err: !!r.errors.length,
      });
    } catch (e) { setMsg({ text: (e as Error).message, err: true }); }
    await refresh().catch(() => {});
    setBusy(false);
  };
  // One group per photo, in the order the photos were read; imported lists come in groups of 40.
  const ready = queue.filter((q) => !q.proposal._pending), lookingUp = queue.length - ready.length;
  const groups: { key: string; label: string; items: QueueItem[] }[] = [];
  const counts: Record<string, number> = {};
  let photoN = 0;
  for (const q of ready) {
    const imported = q.source in SOURCE_LABEL;
    let key = q.photo_path ?? q.asset_id ?? q.id;
    if (imported) { counts[q.source] = (counts[q.source] ?? 0) + 1; key = `${q.source}-${Math.floor((counts[q.source] - 1) / 40)}`; }
    const g = groups.find((x) => x.key === key);
    if (g) g.items.push(q);
    else groups.push({ key, label: imported ? `${SOURCE_LABEL[q.source as ImportSource]}, part ${Math.floor((counts[q.source] - 1) / 40) + 1}` : `Photo ${++photoN}`, items: [q] });
  }
  return (
    <>
      <section>
        <div className="row">
          <h2 className="grow">Review queue</h2>
          <button className="btn" onClick={check} disabled={busy || !canReadPhotos}>{busy ? "Checking…" : "Check album now"}</button>
        </div>
        {!canReadPhotos && <p className="msg err">ANTHROPIC_API_KEY is not set, so photos cannot be read yet.</p>}
        {run && run.ok === false && <p className="msg err" role="alert">The last album import failed ({new Date(run.started_at).toLocaleString()}): {run.error} You can still upload photos under Photos.</p>}
        {run && run.ok && <p className="msg">Last album import: {new Date(run.started_at).toLocaleString()}, {run.new_photos} new photo{run.new_photos === 1 ? "" : "s"}, {run.queued} queued.</p>}
        {msg && <p className={"msg" + (msg.err ? " err" : "")} role="status">{msg.text}</p>}
        {lookingUp > 0 && <p className="msg">{lookingUp} imported book{lookingUp === 1 ? " is" : "s are"} still being looked up. Continue under Kindle &amp; Audible.</p>}
        {!ready.length && <p className="msg">Nothing waiting. New books from the shared album and from uploaded photos land here; nothing reaches the shelf until you confirm it.</p>}
        {ready.length > 0 && <AddCertain ready={ready} onDone={onDone} />}
        {ready.length > 0 && <p className="msg">{ready.length} book{ready.length === 1 ? "" : "s"} in {groups.length} group{groups.length === 1 ? "" : "s"}. Untick any you don&apos;t want, set how the rest should be shelved, then add the group in one go. Unsure ones start unticked.</p>}
      </section>
      {groups.slice(0, shown).map((g) => <ReviewGroup key={g.key} label={g.label} items={g.items} onDone={onDone} />)}
      {groups.length > shown && <button className="btn" onClick={() => setShown(shown + 4)}>Show the next groups ({groups.length - shown} more)</button>}
    </>
  );
}

const UNSURE = 0.6;
const CERTAIN = 0.8;
const SOURCE_GROUPS: [string, string, (q: QueueItem) => boolean][] = [
  ["photos", "Shelf photos", (q) => q.source === "album" || q.source === "upload"],
  ["kindle", "Kindle", (q) => q.source === "kindle"],
  ["audible", "Audible", (q) => q.source === "audible"],
  ["amazon", "Amazon print", (q) => q.source === "amazon"],
];
/** Certain enough to shelve unseen: it has a cover, the reader or the catalogue match was confident, and it is not a second sighting of a shelved book. */
const isCertain = (q: QueueItem) => {
  const imported = q.source in SOURCE_FORMAT;
  return !!q.proposal.cover_path && !!q.proposal.title && (q.confidence ?? 0) >= (imported ? 0.75 : CERTAIN) && (imported || !q.duplicate_of);
};

function AddCertain({ ready, onDone }: { ready: QueueItem[]; onDone: (id: string, book?: Book) => void }) {
  const [on, setOn] = useState<Record<string, boolean>>({ photos: true, kindle: true, audible: true, amazon: true });
  const [status, setStatus] = useState<Status>("read");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const stop = useRef(false);

  const certain = ready.filter(isCertain);
  const groups = SOURCE_GROUPS.map(([key, label, test]) => ({ key, label, items: certain.filter(test) })).filter((g) => g.items.length);
  const chosen = groups.filter((g) => on[g.key]).flatMap((g) => g.items);

  const run = async () => {
    setConfirming(false); setBusy(true); setMsg(null); stop.current = false;
    let done = 0, failed = 0;
    setProgress({ done: 0, total: chosen.length });
    try {
      for (let i = 0; i < chosen.length && !stop.current; i += 12) {
        const part = chosen.slice(i, i + 12);
        // Photo sightings are print copies; imported entries already carry their own format.
        for (const [ids, defaults] of [
          [part.filter((q) => !(q.source in SOURCE_FORMAT)).map((q) => q.id), { status, year_read: null, formats: ["print"] }],
          [part.filter((q) => q.source in SOURCE_FORMAT).map((q) => q.id), { status, year_read: null }],
        ] as [string[], Record<string, unknown>][]) {
          if (!ids.length) continue;
          const r = await api<{ done: string[]; books: Book[]; failed: { id: string; error: string }[] }>("/api/queue", json("POST", { action: "approve", ids, defaults }));
          r.books.forEach((b) => onDone("", b));
          r.done.forEach((id) => onDone(id));
          failed += r.failed.length;
        }
        done += part.length;
        setProgress({ done, total: chosen.length });
      }
      setMsg({ text: `${done - failed} book${done - failed === 1 ? "" : "s"} added to the shelf.` + (failed ? ` ${failed} could not be saved and are still waiting below.` : "") + (stop.current ? " Stopped early; the rest are still waiting." : ""), err: !!failed });
    } catch (e) { setMsg({ text: `${(e as Error).message} ${done} were added before it stopped; the rest are still waiting.`, err: true }); }
    setBusy(false); setProgress(null);
  };

  if (!certain.length && !msg) return null;
  return (
    <div className="item" style={{ borderTop: 0, paddingTop: 0 }}>
      <div className="body">
        <b>Add everything that looks certain</b>
        <span className="msg">{certain.length} of the {ready.length} waiting books have a cover and a confident match. Add them in one go and review only the doubtful ones by hand. You can still change any book afterwards from the shelf or the Library tab.</span>
        {groups.length > 0 && (
          <div className="row" role="group" aria-label="Which sources to include, and how to shelve them">
            {groups.map((g) => <button type="button" key={g.key} className="btn small" aria-pressed={!!on[g.key]} disabled={busy} onClick={() => setOn((o) => ({ ...o, [g.key]: !o[g.key] }))}>{g.label} ({g.items.length})</button>)}
            <select aria-label="Shelve them as" value={status} disabled={busy} onChange={(e) => setStatus(e.target.value as Status)}>
              {STATUSES.map((x) => <option key={x} value={x}>as {STATUS_LABEL[x]}</option>)}
            </select>
          </div>
        )}
        <div className="row">
          {!confirming && !busy && <button className="btn solid" disabled={!chosen.length} onClick={() => setConfirming(true)}>Add {chosen.length} certain book{chosen.length === 1 ? "" : "s"}</button>}
          {confirming && <><span className="msg">Put {chosen.length} book{chosen.length === 1 ? "" : "s"} on the public shelf as “{STATUS_LABEL[status]}”?</span><button className="btn solid small" onClick={run}>Yes, add them</button><button className="btn small" onClick={() => setConfirming(false)}>Cancel</button></>}
          {busy && <button className="btn small" onClick={() => { stop.current = true; }}>Stop</button>}
        </div>
        {progress && <><progress value={progress.done} max={Math.max(1, progress.total)} style={{ width: "100%" }} /><span className="msg" role="status">{progress.done} of {progress.total} done. Keep this page open.</span></>}
        {msg && <p className={"msg" + (msg.err ? " err" : "")} role="status">{msg.text}</p>}
      </div>
    </div>
  );
}


function ReviewGroup({ label, items, onDone }: { label: string; items: QueueItem[]; onDone: (id: string, book?: Book) => void }) {
  const imported = items[0].source in SOURCE_FORMAT ? (items[0].source as ImportSource) : null;
  // Start unticked: unsure entries, and photo sightings of a book already shelved. An imported copy of a shelved book stays ticked, because adding it only records the extra format.
  const [off, setOff] = useState<Record<string, boolean>>(() => Object.fromEntries(items.filter((q) => (q.duplicate_of && !imported) || (q.confidence ?? 1) < UNSURE).map((q) => [q.id, true])));
  const [edits, setEdits] = useState<Record<string, BookInput>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("read");
  const [year, setYear] = useState("");
  const [formats, setFormats] = useState<Format[]>([imported ? SOURCE_FORMAT[imported] : "print"]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const defaults = { status, year_read: status === "read" && year ? Number(year) : null, formats };
  const picked = items.filter((q) => !off[q.id]);
  const send = async (action: "approve" | "reject", ids: string[]) => {
    if (!ids.length) return;
    setBusy(true); setErr("");
    try {
      const r = await api<{ done: string[]; books: Book[]; failed: { id: string; error: string }[] }>("/api/queue", json("POST", { action, ids, defaults, books: Object.fromEntries(ids.filter((id) => edits[id]).map((id) => [id, edits[id]])) }));
      r.books.forEach((b) => onDone("", b));
      r.done.forEach((id) => onDone(id));
      if (r.failed.length) setErr(`${r.failed.length} could not be saved: ${r.failed[0].error}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const toggleFormat = (f: Format) => setFormats((cur) => { const next = cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]; return next.length ? next : cur; });
  const photo = items[0].photo_url;

  return (
    <section>
      <div className="row">
        <h2 className="grow">{label} · {items.length} book{items.length === 1 ? "" : "s"}</h2>
        {photo && <a className="btn small" href={photo} target="_blank" rel="noreferrer">See the photo</a>}
      </div>
      <div className="row" role="group" aria-label="How to shelve the ticked books">
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
        </select>
        {status === "read" && <input aria-label="Year read (optional)" placeholder="Year read" type="number" inputMode="numeric" min={1950} max={2100} style={{ width: "7.5em" }} value={year} onChange={(e) => setYear(e.target.value)} />}
        {FORMATS.map((f) => <button type="button" key={f} className="btn small" aria-pressed={formats.includes(f)} onClick={() => toggleFormat(f)}>{FORMAT_LABEL[f]}</button>)}
      </div>
      {items.map((q) => {
        const b = edits[q.id] ?? q.proposal;
        const unsure = (q.confidence ?? 1) < UNSURE;
        return openId === q.id ? (
          <div className="item" key={q.id}>
            <Thumb b={b} />
            <div className="body">
              <BookFields value={edits[q.id] ?? { ...q.proposal, ...defaults }} onChange={(v) => setEdits((e) => ({ ...e, [q.id]: v }))} idp={q.id} />
              <p className="msg">{imported ? "Listed in the export" : "Read from the photo"} as “{q.detected_title}”{q.detected_author ? ` by ${q.detected_author}` : ""}{!imported && q.confidence != null ? ` (${Math.round(q.confidence * 100)}% sure)` : ""}.</p>
              <div className="row">
                <button className="btn solid small" disabled={busy || !b.title.trim()} onClick={() => send("approve", [q.id])}>Add to shelf</button>
                <button className="btn small" disabled={busy} onClick={() => send("reject", [q.id])}>Skip</button>
                <button className="btn small" onClick={() => setOpenId(null)}>Done editing</button>
              </div>
            </div>
          </div>
        ) : (
          <label className="item pick" key={q.id}>
            <input type="checkbox" checked={!off[q.id]} onChange={(e) => setOff((o) => ({ ...o, [q.id]: !e.target.checked }))} aria-label={`Include ${b.title}`} />
            <Thumb b={b} />
            <span className="body">
              <b>{b.title}</b>
              <span className="msg">
                {b.author || "Author unknown"}
                {q.proposal._bought ? ` · bought ${q.proposal._bought}` : ""}
                {q.duplicate_of && (imported ? <span> · already on your shelf, adds {FORMAT_LABEL[SOURCE_FORMAT[imported]]}</span> : <span className="err"> · already on your shelf</span>)}
                {unsure && (imported ? <span className="err">{q.proposal._gift ? " · ordered as a gift, may not be yours" : " · not found in the book catalogues, may not be a book"}</span> : <span className="err"> · only {Math.round((q.confidence ?? 0) * 100)}% sure</span>)}
                {edits[q.id] && " · edited"}
              </span>
              <span className="row"><button type="button" className="btn small" onClick={(e) => { e.preventDefault(); setOpenId(q.id); }}>Edit</button></span>
            </span>
          </label>
        );
      })}
      <div className="row">
        <button className="btn solid" disabled={busy || !picked.length} onClick={() => send("approve", picked.map((q) => q.id))}>{busy ? "Saving…" : `Add ${picked.length} ticked to shelf`}</button>
        <button className="btn" disabled={busy || picked.length === items.length} onClick={() => send("reject", items.filter((q) => off[q.id]).map((q) => q.id))}>Skip {items.length - picked.length} unticked</button>
        <button className="btn small" disabled={busy} onClick={() => setOff(picked.length === items.length ? Object.fromEntries(items.map((q) => [q.id, true])) : {})}>{picked.length === items.length ? "Untick all" : "Tick all"}</button>
      </div>
      {err && <p className="msg err" role="alert">{err}</p>}
    </section>
  );
}

/* ------------------------------ add a book ------------------------------ */

function AddBook({ onAdded }: { onAdded: (b: Book) => void }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [draft, setDraft] = useState<BookInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ proposal: BookInput; duplicate: { title: string } | null }>(`/api/lookup?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}`);
      setDraft({ status: "read", formats: ["print"], ...r.proposal });
      if (r.duplicate) setMsg({ text: `“${r.duplicate.title}” is already on your shelf.`, err: true });
      else if (!r.proposal.cover_path) setMsg({ text: "No cover found for that title. You can still add it, and upload a cover photo later under Photos." });
    } catch (e) { setMsg({ text: (e as Error).message, err: true }); }
    setBusy(false);
  };
  const add = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const b = await api<Book>("/api/books", json("POST", draft));
      onAdded(b); setDraft(null); setTitle(""); setAuthor("");
      setMsg({ text: `Added “${b.title}” to the shelf.` });
    } catch (e) { setMsg({ text: (e as Error).message, err: true }); }
    setBusy(false);
  };
  return (
    <section>
      <h2>Add a book</h2>
      <form onSubmit={lookup} className="row">
        <input className="grow" placeholder="Title" aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="grow" placeholder="Author (optional)" aria-label="Author" value={author} onChange={(e) => setAuthor(e.target.value)} />
        <button className="btn solid" disabled={busy || !title.trim()}>{busy && !draft ? "Looking…" : "Look up"}</button>
      </form>
      {msg && <p className={"msg" + (msg.err ? " err" : "")} role="status">{msg.text}</p>}
      {draft && (
        <div className="item">
          <Thumb b={draft} />
          <div className="body">
            <BookFields value={draft} onChange={setDraft} idp="add" />
            {draft.summary && <p className="msg">{draft.summary}</p>}
            <div className="row">
              <button className="btn solid" disabled={busy || !draft.title.trim()} onClick={add}>Add to shelf</button>
              <button className="btn" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/* ------------------------------ photos ------------------------------ */

function Photos({ books, canReadPhotos, onQueued, onBook }: { books: Book[]; canReadPhotos: boolean; onQueued: () => Promise<void>; onBook: (b: Book) => void }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [bookId, setBookId] = useState("");
  const send = async (kind: "shelf" | "cover", file: File | undefined, input: HTMLInputElement) => {
    if (!file) return;
    setBusy(kind); setMsg({ text: kind === "shelf" ? "Reading the photo. A full shelf can take a minute or two." : "Saving the cover." });
    const form = new FormData();
    form.set("kind", kind); form.set("file", await shrinkPhoto(file), "photo.jpg");
    if (kind === "cover") form.set("bookId", bookId);
    try {
      let r = await api<{ queued?: number; book?: Book; job?: string }>("/api/upload", { method: "POST", body: form });
      if (r.job) {
        // The live site reads the photo in the background; ask until it has finished.
        const job = r.job, done = await waitFor(async () => { const j = await api<{ status: string; queued?: number; error?: string | null }>(`/api/upload?job=${job}`); return j.status === "running" ? null : j; });
        if (!done) { setMsg({ text: "Still reading that photo. Its books will appear under Review when it finishes; come back in a few minutes." }); input.value = ""; setBusy(""); return; }
        if (done.status === "error") throw new Error(done.error || "That photo could not be read.");
        r = { queued: done.queued };
      }
      if (kind === "shelf") { await onQueued(); setMsg({ text: r.queued ? `Found ${r.queued} new book${r.queued === 1 ? "" : "s"}. They are waiting under Review.` : "No new books found in that photo." }); }
      else if (r.book) { onBook(r.book); setMsg({ text: `New cover saved for “${r.book.title}”.` }); }
    } catch (e) { setMsg({ text: (e as Error).message, err: true }); }
    input.value = ""; setBusy("");
  };
  return (
    <section>
      <h2>Photos</h2>
      <div className="field">
        <label htmlFor="shelf-photo">Shelf or stack photo: the books it shows go to the review queue</label>
        <input id="shelf-photo" type="file" accept="image/*" disabled={!!busy || !canReadPhotos} onChange={(e) => send("shelf", e.target.files?.[0], e.target)} />
        {!canReadPhotos && <p className="msg err">ANTHROPIC_API_KEY is not set, so shelf photos cannot be read yet.</p>}
      </div>
      <div className="field">
        <label htmlFor="cover-book">Cover photo for a book already on the shelf</label>
        <select id="cover-book" value={bookId} onChange={(e) => setBookId(e.target.value)}>
          <option value="">Choose a book…</option>
          {[...books].sort((a, b) => a.title.localeCompare(b.title)).map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
        <input aria-label="Cover photo" type="file" accept="image/*" disabled={!!busy || !bookId} onChange={(e) => send("cover", e.target.files?.[0], e.target)} />
      </div>
      {msg && <p className={"msg" + (msg.err ? " err" : "")} role="status">{msg.text}</p>}
    </section>
  );
}

/* ------------------------------ library ------------------------------ */

function Library({ books, onChange, onDelete }: { books: Book[]; onChange: (b: Book) => void; onDelete: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = books.filter((b) => (b.title + " " + b.author).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.title.localeCompare(b.title));
  return (
    <section>
      <h2>Library</h2>
      <input placeholder="Search title or author" aria-label="Search title or author" value={q} onChange={(e) => setQ(e.target.value)} />
      {!shown.length && <p className="msg">{books.length ? "No books match that search." : "No books yet. Add one, or confirm some from the review queue."}</p>}
      {shown.slice(0, 60).map((b) =>
        openId === b.id ? <LibraryEdit key={b.id} book={b} onChange={onChange} onDelete={onDelete} close={() => setOpenId(null)} /> : (
          <div className="item" key={b.id}>
            <Thumb b={b} />
            <div className="body">
              <b>{b.title}{b.loved ? " ♥" : ""}</b>
              <span className="msg">{[b.author, b.status === "read" ? (b.year_read ? `read ${b.year_read}` : "read") : b.status === "owned" ? "own, not reading" : "to read"].filter(Boolean).join(" · ")}</span>
              <div className="row"><button className="btn small" onClick={() => setOpenId(b.id)}>Edit</button></div>
            </div>
          </div>
        ),
      )}
      {shown.length > 60 && <p className="msg">Showing the first 60 of {shown.length}. Search to narrow it down.</p>}
    </section>
  );
}

function LibraryEdit({ book, onChange, onDelete, close }: { book: Book; onChange: (b: Book) => void; onDelete: (id: string) => void; close: () => void }) {
  const [draft, setDraft] = useState<BookInput>(book);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  const save = () => run(async () => { onChange(await api<Book>(`/api/books/${book.id}`, json("PATCH", draft))); close(); });
  const remove = () => run(async () => { await api(`/api/books/${book.id}`, { method: "DELETE" }); onDelete(book.id); });
  return (
    <div className="item">
      <Thumb b={draft} />
      <div className="body">
        <BookFields value={draft} onChange={setDraft} idp={book.id} />
        <Sources bookId={book.id} />
        <div className="row">
          <button className="btn solid" disabled={busy || !draft.title.trim()} onClick={save}>Save</button>
          <button className="btn" disabled={busy} onClick={close}>Cancel</button>
          {confirming
            ? <><span className="msg err">Remove this book for good?</span><button className="btn small danger" disabled={busy} onClick={remove}>Yes, remove</button><button className="btn small" onClick={() => setConfirming(false)}>Keep</button></>
            : <button className="btn small danger" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => setConfirming(true)}>Remove…</button>}
        </div>
        {err && <p className="msg err" role="alert">{err}</p>}
      </div>
    </div>
  );
}

type Source = { id: string; source: QueueItem["source"]; asset_id: string | null; photo_url: string | null; detected_title: string; detected_author: string; bought: number | null; gift: boolean; queued_at: string; added_at: string | null };
const ORIGIN: Record<QueueItem["source"], string> = { album: "Shared photo album", upload: "Photo upload", kindle: "Kindle library", audible: "Audible library", amazon: "Amazon order history" };
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/** Where a book came from, for the owner only: the photo it was spotted in, or the purchase record it was imported from. */
function Sources({ bookId }: { bookId: string }) {
  const [items, setItems] = useState<Source[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ sources: Source[] }>(`/api/books/${bookId}/sources`).then((d) => setItems(d.sources), (e) => setErr((e as Error).message)); }, [bookId]);
  return (
    <div className="sources">
      <b>Where it came from</b>
      {err && <p className="msg err">{err}</p>}
      {!items && !err && <p className="msg">Looking…</p>}
      {items && !items.length && <p className="msg">No record. It was added by hand, or before sources were kept.</p>}
      {items?.map((s) => {
        const code = s.asset_id?.includes(":") ? s.asset_id.split(":").slice(1).join(":") : null;
        return (
          <div className="row" key={s.id}>
            {s.photo_url && <a href={s.photo_url} target="_blank" rel="noopener"><img className="cover" src={s.photo_url} alt="The photo this book was found in" loading="lazy" /></a>}
            <span className="msg">
              {ORIGIN[s.source]}{s.bought ? `, bought ${s.bought}` : ""}{s.gift ? " (gift order)" : ""}
              {code && <> · {s.source === "amazon" || s.source === "kindle" ? <a href={`https://www.amazon.com/dp/${code}`} target="_blank" rel="noopener">{code}</a> : code}</>}
              <br />Listed as &ldquo;{s.detected_title}&rdquo;{s.detected_author ? ` by ${s.detected_author}` : ""} · added {day(s.added_at)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
