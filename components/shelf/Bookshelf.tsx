"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { SITE_NAME } from "@/lib/site";
import { FORMATS, FORMAT_LABEL, KIDS_TOPIC, STATUSES, STATUS_LABEL, TOPICS, type Book } from "@/lib/types";
import BookCard from "./BookCard";
import Scene from "./Scene";
import { LENSES, SIDE, computeLayout, toShelf, widthFor, type Lens } from "./model";
import { canvasFonts } from "./textures";

/** A pill that opens a short list of choices below it. */
function Drop<T extends string>({ label, value, options, open, onOpen, onPick, className = "" }: { label: string; value: T; options: [T, string][]; open: boolean; onOpen: (open: boolean) => void; onPick: (v: T) => void; className?: string }) {
  return (
    <div className={"drop " + className}>
      <button className={"pill pick" + (open ? " on" : "")} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${options.find(([k]) => k === value)?.[1]}`} onClick={() => onOpen(!open)}>
        {options.find(([k]) => k === value)?.[1]}<i aria-hidden="true" />
      </button>
      {open && (
        <div className="sheet drop-list" role="listbox" aria-label={label}>
          {options.map(([k, text]) => <button key={k} role="option" aria-selected={k === value} onClick={() => onPick(k)}>{text}</button>)}
        </div>
      )}
    </div>
  );
}

export default function Bookshelf({ initial, isAdmin }: { initial: Book[]; isAdmin: boolean }) {
  const [books, setBooks] = useState(initial);
  const [lens, setLens] = useState<Lens>("topic");
  const [then, setThen] = useState<Lens>("published");
  // Filter value is "all", "loved", or "<kind>:<value>" for a status, format or topic.
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  // Grown-up books and children's books are two separate shelves; only one is ever on screen.
  const [aud, setAud] = useState<"adult" | "kids">("adult");
  useEffect(() => { try { if (localStorage.getItem("shelf-audience") === "kids") setAud("kids"); } catch { /* no storage: start on Adult */ } }, []);
  const chooseAud = (a: "adult" | "kids") => { setAud(a); setCurrentId(null); setFilter("all"); setQuery(""); setPanel(null); try { localStorage.setItem("shelf-audience", a); } catch { /* not remembered */ } };
  const [panel, setPanel] = useState<"filter" | "menu" | "aud" | "lens" | null>(null);
  const [about, setAbout] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  // The book picked out with the arrow keys (none while the mouse is in charge).
  const [kbId, setKbId] = useState<string | null>(null);
  const lastId = useRef<string | null>(null);
  const [cw, setCw] = useState(0);
  const [winH, setWinH] = useState(800);
  const [ready, setReady] = useState(false);
  const [dark, setDark] = useState(false);
  const [reduce, setReduce] = useState(false);
  const [webgl, setWebgl] = useState(true);

  const stage = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ mx: number; my: number; on?: boolean }>({ mx: 0, my: 0, on: false });
  const labelEls = useRef<(HTMLDivElement | null)[]>([]);
  const currentRef = useRef<string | null>(null);
  currentRef.current = currentId;

  useEffect(() => {
    const el = stage.current!;
    const measure = () => { setCw(el.clientWidth); setWinH(window.innerHeight); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    measure();
    const mqDark = matchMedia("(prefers-color-scheme:dark)"), mqMotion = matchMedia("(prefers-reduced-motion:reduce)");
    const theme = () => { const t = document.documentElement.dataset.theme; setDark(t ? t === "dark" : mqDark.matches); };
    theme(); setReduce(mqMotion.matches);
    mqDark.addEventListener("change", theme);
    try { const c = document.createElement("canvas"); if (!(c.getContext("webgl2") || c.getContext("webgl"))) setWebgl(false); } catch { setWebgl(false); }
    // Spines are drawn with these fonts, so wait for them (briefly) before the first draw.
    Promise.race([
      Promise.all(canvasFonts().map(([f, w]) => document.fonts.load(`${w} 40px ${f}`))),
      new Promise((r) => setTimeout(r, 2500)),
    ]).catch(() => {}).then(() => setReady(true));
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setCurrentId(null); setKbId(null); setPanel(null); setAbout(false); } };
    document.addEventListener("keydown", esc);
    // Any press outside the bar closes its open panel.
    const away = (e: Event) => { if (!(e.target as Element | null)?.closest?.(".topbar")) setPanel(null); };
    document.addEventListener("pointerdown", away); document.addEventListener("click", away);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); mqDark.removeEventListener("change", theme); document.removeEventListener("keydown", esc); document.removeEventListener("pointerdown", away); document.removeEventListener("click", away); };
  }, []);

  const pool = useMemo(() => books.filter((b) => (b.topic === KIDS_TOPIC) === (aud === "kids")), [books, aud]);
  const shown = useMemo(() => {
    const [kind, value] = filter.split(/:(.*)/);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return pool.filter((b) => !words.length || words.every((w) => (b.title + " " + b.author).toLowerCase().includes(w))).filter((b) => filter === "all" || (filter === "loved" && b.loved) || (kind === "status" && b.status === value) || (kind === "format" && (b.formats as string[]).includes(value)) || (kind === "topic" && b.topic === value));
  }, [pool, filter, query]);
  const shelf = useMemo(() => shown.map(toShelf), [shown]);
  const topics = useMemo(() => { const have = new Set(pool.map((b) => b.topic)); have.delete(KIDS_TOPIC); return [...(TOPICS as readonly string[]).filter((t) => have.has(t)), ...[...have].filter((t) => !(TOPICS as readonly string[]).includes(t)).sort()]; }, [pool]);
  const W = widthFor(cw || 1080);
  const layout = useMemo(() => computeLayout(shelf, lens, then, W), [shelf, lens, then, W]);
  const height = Math.round(((cw || 1080) * (layout.H + 1)) / (W + SIDE * 2 + 0.9));
  const current = books.find((b) => b.id === currentId) ?? null;
  const hover = shelf.find((b) => b.id === hoverId) ?? null;
  const read = pool.filter((b) => b.status === "read");

  const openEvent = useRef<Event | null>(null);
  const open = useCallback((id: string, ev?: Event) => {
    openEvent.current = ev ?? null;
    setHoverId(null);
    setKbId(null);
    lastId.current = id;
    setCurrentId(id);
    const el = stage.current;
    if (el && innerWidth < 720 && Math.abs(el.getBoundingClientRect().top) > 12) el.scrollIntoView({ block: "start" });
  }, []);

  const pick = () => {
    const pool = shown.filter((b) => b.status === "to_read" && b.id !== currentId);
    if (pool.length) open(pool[Math.floor(Math.random() * pool.length)].id);
  };

  const onMove = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    if (kbId) setKbId(null);
    pointer.current.on = e.pointerType === "mouse";
    pointer.current.mx = (2 * (e.clientX - r.left)) / r.width - 1;
    pointer.current.my = Math.max(-1, Math.min(1, (e.clientY - innerHeight / 2) / (innerHeight / 2)));
    if (tip.current) tip.current.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 270)}px,${e.clientY + 18}px)`;
  };

  /* ---------- arrow keys ---------- */
  // Where a book's place on the shelf sits on screen right now.
  const screenPos = useCallback((id: string) => {
    const T = layout.targets.get(id), el = stage.current;
    if (!T || !el) return null;
    const r = el.getBoundingClientRect(), ppu = r.width / (W + SIDE * 2 + 0.9);
    return { x: r.left + r.width / 2 + T.x * ppu, y: r.top + ((layout.H + 1) / 2 - T.y) * ppu, r };
  }, [layout, W]);
  // Scroll just enough to bring a book's row comfortably into view; returns where it then sits.
  const reveal = useCallback((id: string) => {
    let p = screenPos(id);
    if (p && (p.y < 170 || p.y > innerHeight - 150)) { window.scrollBy({ top: p.y - innerHeight / 2, behavior: "auto" }); p = screenPos(id); }
    return p;
  }, [screenPos]);
  const nav = useRef<(e: KeyboardEvent) => void>(() => {});
  nav.current = (e) => {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    const el = e.target as HTMLElement | null;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || about || panel) return;
    // Typing in the search box or in a book's notes keeps the arrow keys for the text.
    if (el?.closest?.("input,textarea,select,[contenteditable='true']")) return;
    if ((e.key === "Enter" || e.key === " ") && kbId && !currentId && !el?.closest?.("button,a,summary")) { e.preventDefault(); open(kbId); return; }
    if (!dir) return;
    const rows = layout.rows, at = (id: string | null) => { if (!id) return null; for (let r = 0; r < rows.length; r++) { const i = rows[r].findIndex((b) => b.id === id); if (i >= 0) return [r, i] as const; } return null; };
    const onScreen = (id: string | null) => { const p = id ? screenPos(id) : null; return !!p && p.y > 60 && p.y < innerHeight - 40; };
    let here = at(currentId) ?? at(kbId) ?? at(hoverId) ?? (onScreen(lastId.current) ? at(lastId.current) : null);
    let next: string | null = null;
    if (!here) {
      // Nothing picked yet: start with the first book of the first row on screen.
      const r = rows.findIndex((row) => row.length && onScreen(row[0].id));
      next = (rows[r < 0 ? rows.findIndex((row) => row.length) : r] ?? [])[0]?.id ?? null;
    } else if (dir[0]) {
      // Left and right run along the row and on into the next one.
      let [r, i] = here; i += dir[0];
      while (r >= 0 && r < rows.length && (i < 0 || i >= rows[r].length)) { r += dir[0]; if (r >= 0 && r < rows.length) i = dir[0] > 0 ? 0 : rows[r].length - 1; }
      next = rows[r]?.[i]?.id ?? null;
    } else {
      // Up and down go to the book most nearly above or below.
      const x = rows[here[0]][here[1]].x; let r = here[0] + dir[1];
      while (r >= 0 && r < rows.length && !rows[r].length) r += dir[1];
      next = rows[r]?.reduce((best, b) => (Math.abs(b.x - x) < Math.abs(best.x - x) ? b : best), rows[r][0])?.id ?? null;
    }
    if (!next && !here) return;
    e.preventDefault();
    if (!next) return;
    // A toolbar button that still has focus from a click would swallow Enter; hand the keyboard to the shelf.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest("button,a")) active.blur();
    const p = reveal(next);
    if (currentId) { open(next); return; }
    lastId.current = next;
    setKbId(next);
    if (p) {
      // The light and the name tag follow the keyboard the way they follow the mouse.
      pointer.current = { on: true, mx: (2 * (p.x - p.r.left)) / p.r.width - 1, my: Math.max(-1, Math.min(1, (p.y - innerHeight / 2) / (innerHeight / 2))) };
      if (tip.current) tip.current.style.transform = `translate(${Math.min(p.x + 16, innerWidth - 270)}px,${p.y + 18}px)`;
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => nav.current(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // A search, filter or re-sort can take the picked book off the shelf.
  useEffect(() => { if (kbId && !layout.targets.has(kbId)) setKbId(null); }, [layout, kbId]);

  // Owner edits from the card: save, then update the shelf in place.
  const patch = useCallback(async (id: string, fields: Partial<Book>) => {
    setBooks((bs) => bs.map((b) => (b.id === id ? { ...b, ...fields } : b)));
    const r = await fetch(`/api/books/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
    if (!r.ok) alert("That change could not be saved. Reload the page and try again.");
  }, []);

  return (
    <>
      <div className={"wrap shelf-page" + (currentId ? " reading" : "")}>
        <h1 className="sr-only">{SITE_NAME}</h1>
        {/* A floating bar: mark and arrangement on the left, search and filter in the middle, actions on the right. */}
        <nav className="topbar" aria-label="Arrange, search and filter the shelf">
          <div className="tb-side">
            <button className="pill mark" aria-label={`${SITE_NAME}: back to the top`} title={SITE_NAME} onClick={() => window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" })}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="5" width="4" height="15" rx="1" /><rect x="8.5" y="3" width="4" height="17" rx="1" /><rect x="14.5" y="7" width="4" height="13" rx="1" transform="rotate(-12 16.5 13.5)" /></svg>
            </button>
            <Drop className="aud wide-only" label="Which shelf" value={aud} options={[["adult", "Adult"], ["kids", "Kids"]]} open={panel === "aud"} onOpen={(o) => setPanel(o ? "aud" : null)} onPick={chooseAud} />
            <Drop label="Arrange by" value={lens} options={LENSES.map(([k, label]) => [k, k === "published" ? "Year" : label])} open={panel === "lens"} onOpen={(o) => setPanel(o ? "lens" : null)}
              onPick={(k) => { setPanel(null); setCurrentId(null); setLens(k); if (k === then) setThen(LENSES.find(([x]) => x !== k)![0]); }} />
          </div>
          <div className={"tb-search" + (panel === "filter" ? " open" : "")}>
            <div className="search-row">
            <Drop className="aud narrow-only" label="Which shelf" value={aud} options={[["adult", "Adult"], ["kids", "Kids"]]} open={panel === "aud"} onOpen={(o) => setPanel(o ? "aud" : null)} onPick={chooseAud} />
            <div className="pill search">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" strokeWidth="2" /><path d="M16 16l4.5 4.5" fill="none" strokeWidth="2" strokeLinecap="round" /></svg>
              <input id="search" type="search" placeholder="Search & filter" aria-label="Search title or author" value={query} autoComplete="off"
                onFocus={() => setPanel("filter")} onChange={(e) => { setCurrentId(null); setQuery(e.target.value); }} />
              {filter !== "all" || query.trim()
                ? <button className="chipcount" onClick={() => { setFilter("all"); setQuery(""); }} aria-label={`Showing ${shown.length} of ${pool.length}. Clear search and filter`}>{shown.length.toLocaleString("en-US")} of {pool.length.toLocaleString("en-US")} ×</button>
                : <span className="chipcount total" aria-label={`${pool.length} books on this shelf`}>{pool.length.toLocaleString("en-US")} books</span>}
            </div>
            </div>
            {panel === "filter" && (
              <div className="sheet" role="group" aria-label="Filter the shelf">
                {([["", [["all", "All books"], ["loved", "♥ Loved"]]], ["Status", STATUSES.map((x) => [`status:${x}`, STATUS_LABEL[x]])], ["Format", FORMATS.map((x) => [`format:${x}`, FORMAT_LABEL[x]])], ["Topic", topics.map((t) => [`topic:${t}`, t])]] as [string, string[][]][]).filter(([, opts]) => opts.length).map(([title, opts]) => (
                  <div className="chiprow" key={title || "top"}>
                    {title && <span>{title}</span>}
                    {opts.map(([v, label]) => <button key={v} className="chipbtn" aria-pressed={filter === v} onClick={() => { setCurrentId(null); setFilter(filter === v ? "all" : v); }}>{label}</button>)}
                  </div>
                ))}
                <div className="chiprow end"><button className="chipbtn" onClick={() => setPanel(null)}>Done</button></div>
              </div>
            )}
          </div>
          <div className="tb-side right">
            <button className="pill next" onClick={pick} disabled={!shown.some((b) => b.status === "to_read")}>Pick my next book</button>
            <button className={"pill menu" + (panel === "menu" ? " on" : "")} aria-label="More" aria-expanded={panel === "menu"} onClick={() => setPanel(panel === "menu" ? null : "menu")}><i /><i /></button>
            {panel === "menu" && (
              <div className="sheet menu-sheet">
                <p className="big">{read.length.toLocaleString("en-US")} <small>{aud === "kids" ? "kids' books read" : "read"}</small></p>
                <p className="stats">{pool.filter((b) => b.status === "to_read").length} waiting · {pool.filter((b) => b.status === "owned").length} unread on the shelf · {read.filter((b) => b.loved).length} loved · {read.reduce((n, b) => n + (b.pages ?? 0), 0).toLocaleString("en-US")} pages</p>
                <p className="stats">Showing {shown.length.toLocaleString("en-US")}{shown.length !== pool.length ? ` of ${pool.length.toLocaleString("en-US")}` : ""} books · {FORMATS.map((f) => `${shown.filter((b) => (b.formats as string[]).includes(f)).length.toLocaleString("en-US")} ${FORMAT_LABEL[f]}`).join(" · ")}</p>
                <div className="chiprow"><span>Then by</span>
                  {LENSES.filter(([k]) => k !== lens).map(([k, label]) => <button key={k} className="chipbtn" aria-pressed={then === k} onClick={() => setThen(k)}>{label}</button>)}
                </div>
                {shown.some((b) => b.status === "to_read") && <div className="chiprow only-narrow"><button className="chipbtn" onClick={() => { setPanel(null); pick(); }}>Pick my next book</button></div>}
                <p className="stats small">Spines are drawn in each cover&apos;s colours. Covers from Open Library, Google Books and Amazon.</p>
                <nav className="menu-links" aria-label="About and other sites">
                  <button onClick={() => { setPanel(null); setAbout(true); }}>About this shelf</button>
                  <a href="/admin">{isAdmin ? "Manage books" : "Owner sign-in"}</a>
                </nav>
              </div>
            )}
          </div>
        </nav>
        <div
          className="stage"
          ref={stage}
          style={{ height }}
          onPointerMove={onMove}
          onPointerLeave={() => { pointer.current.mx = pointer.current.my = 0; pointer.current.on = false; }}
          onClick={(e) => { setPanel(null); if (currentRef.current && e.nativeEvent !== openEvent.current) setCurrentId(null); }}
        >
          {/* The 3D view is a screen-sized window that sticks while the tall bookcase scrolls past. */}
          <div className="window" style={{ height: Math.min(height, winH) }}>
          {!webgl ? (
            <p>This browser can&apos;t draw the 3D shelf.</p>
          ) : (
            ready && cw > 0 && (
              <Canvas
                dpr={[1, 2]}
                gl={{ antialias: true, alpha: true }}
                camera={{ fov: 30, near: 0.5, far: 300, position: [0, 0, 30] }}
                style={{ cursor: hover && !currentId ? "pointer" : undefined }}
                aria-label="Bookcase. Hover a book to slide it out, click to open it. Arrow keys move between books, Enter opens one, Escape closes it."
              >
                <Scene books={shelf} layout={layout} currentId={currentId} focusId={kbId} dark reduce={reduce} pointer={pointer} labelEls={labelEls} stage={stage} onOpen={open} onHover={setHoverId} />
              </Canvas>
            )
          )}
          {ready && layout.labels.map((l, i) => (
            <div key={`${l.t}-${i}`} className="plate" style={{ opacity: 0 }} ref={(el) => { labelEls.current[i] = el; }}>{l.t}</div>
          ))}
          {ready && !shown.length && <div className="empty">{pool.length ? "No books match." : books.length ? (aud === "kids" ? "No children's books on the shelf yet." : "No books on this shelf yet.") : "The shelves are empty. Books appear here once they are confirmed."}</div>}
          </div>
        </div>
      </div>
      <div className="tip" ref={tip} hidden={!hover || !!currentId}>
        {hover && (<><b>{hover.t}</b>{hover.a}</>)}
      </div>
      {about && (
        <div className="about-veil" onClick={() => setAbout(false)}>
          <aside className="about" role="dialog" aria-labelledby="about-title" onClick={(e) => e.stopPropagation()}>
            <button className="x" onClick={() => setAbout(false)} aria-label="Close">×</button>
            <h2 id="about-title">About this shelf</h2>
            <p>This is a running record of every book I own, in print and on my devices: what is here, what has been read and what is waiting.</p>
            <p>It keeps itself up to date from pictures and accounts rather than typing.</p>
            <ul>
              <li><b>A photo of a shelf.</b> Snap a shelf or a stack and every spine in the picture is read: title and author, a few dozen books at a time.</li>
              <li><b>A photo of one book.</b> A new arrival gets its own picture, or its cover photographed.</li>
              <li><b>Kindle and Audible.</b> The libraries are read directly, so ebooks and audiobooks sit beside the print copies.</li>
              <li><b>Amazon orders.</b> Print purchases come in from Amazon&apos;s own export of the order history.</li>
            </ul>
            <p>Photos go into a shared album and are picked up overnight. Each book is then looked up for its cover, page count and year, matched against what is already here so nothing appears twice, and held until it is confirmed. A book owned in print and on Kindle shows once, marked with both.</p>
            <p>The spines are drawn from each book&apos;s real cover; click any book to see the cover itself.</p>
            <h3>Finding your way around</h3>
            <ul>
              <li><b>Adult or Kids.</b> The switch at the top picks the shelf. The two are never mixed.</li>
              <li><b>Arrange.</b> Author, Year or Topic sets the order. The menu at the top right adds a second order within it, such as by topic and then by year.</li>
              <li><b>Search and filter.</b> Type a title or author in the search box. Clicking it also offers filters: loved, status, format and topic. The count beside it clears them.</li>
              <li><b>Open a book.</b> Click or tap a book to open it for its cover, details and links. With a mouse, hovering slides it out first.</li>
              <li><b>Pick my next book.</b> Pulls out one at random from those waiting to be read.</li>
            </ul>
            <h3>Keyboard</h3>
            <dl className="keys">
              <dt><kbd>←</kbd><kbd>→</kbd></dt><dd>Move along the row</dd>
              <dt><kbd>↑</kbd><kbd>↓</kbd></dt><dd>Move between rows</dd>
              <dt><kbd>Enter</kbd> or <kbd>Space</kbd></dt><dd>Open the chosen book</dd>
              <dt><kbd>Esc</kbd></dt><dd>Close a book, a menu or this panel</dd>
            </dl>
            <p className="links"><a href="https://projects.dandemole.com/bookshelf/" target="_blank" rel="noreferrer">Built from the Virtual Bookshelf starter ↗</a></p>
          </aside>
        </div>
      )}
      {current && <BookCard key={current.id} book={current} isAdmin={isAdmin} onClose={() => setCurrentId(null)} onPatch={(f) => { if (f.topic !== undefined && (f.topic === KIDS_TOPIC) !== (current.topic === KIDS_TOPIC)) setCurrentId(null); patch(current.id, f); }} />}
    </>
  );
}
