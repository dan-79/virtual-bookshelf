"use client";

import { useRef, useState } from "react";
import { unzipSync, strFromU8 } from "fflate";
import { SOURCE_LABEL, readExportFile, wantedInZip, type ImportRow, type ImportSource, type ParsedFile } from "@/lib/exports";

type Pick = ParsedFile & { as: ImportSource | "" };

/** Amazon, Kindle and Audible: read the export files here in the browser, queue the titles, then look them up in small batches. */
export default function Imports({ waiting, refresh }: { waiting: number; refresh: () => Promise<void> }) {
  const [files, setFiles] = useState<Pick[]>([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [left, setLeft] = useState(waiting);
  const [total, setTotal] = useState(waiting);
  const stop = useRef(false);

  const read = async (list: FileList | null, input: HTMLInputElement) => {
    if (!list?.length) return;
    setBusy("read"); setMsg(null);
    const out: Pick[] = [];
    try {
      for (const f of Array.from(list)) {
        if (/\.zip$/i.test(f.name)) {
          if (f.size > 1.5e9) { out.push({ name: f.name, guess: null, as: "", rows: [], total: 0, note: "This zip is too large to open in the browser. Unzip it and choose the CSV files inside instead." }); continue; }
          const inside = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => wantedInZip(e.name) && e.originalSize < 80e6 });
          const names = Object.keys(inside);
          if (!names.length) out.push({ name: f.name, guess: null, as: "", rows: [], total: 0, note: "No Kindle, Audible or order-history files found inside this zip." });
          for (const n of names) { const p = readExportFile(n, strFromU8(inside[n])); out.push({ ...p, as: p.guess ?? "" }); }
        } else {
          const p = readExportFile(f.name, await f.text());
          out.push({ ...p, as: p.guess ?? "" });
        }
      }
      setFiles(out);
    } catch (e) { setMsg({ text: `Could not read that file: ${(e as Error).message}`, err: true }); }
    input.value = ""; setBusy("");
  };

  const lookUp = async (startTotal: number) => {
    stop.current = false; setBusy("lookup"); setTotal(startTotal);
    try {
      for (;;) {
        const r = await fetch("/api/imports/enrich", { method: "POST" });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Lookups failed (${r.status})`);
        setLeft(d.remaining);
        if (!d.remaining || !d.done || stop.current) break;
      }
      await refresh();
      setMsg({ text: stop.current ? "Paused. Press Continue to carry on." : "All looked up. The books are waiting under Review." });
    } catch (e) { setMsg({ text: `${(e as Error).message} Press Continue to try again.`, err: true }); await refresh().catch(() => {}); }
    setBusy("");
  };

  const queue = async () => {
    const rows: ImportRow[] = files.flatMap((f) => (f.as ? f.rows.map((r) => ({ ...r, source: f.as as ImportSource })) : []));
    setBusy("queue"); setMsg(null);
    try {
      let added = 0, skipped = 0;
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await fetch("/api/imports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: rows.slice(i, i + 1000) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Import failed (${r.status})`);
        added += d.added; skipped += d.skipped;
      }
      setFiles([]);
      setMsg({ text: `${added} book${added === 1 ? "" : "s"} taken in${skipped ? `, ${skipped} skipped because they were imported before` : ""}. Looking them up now.` });
      setLeft(left + added);
      if (left + added > 0) await lookUp(left + added); else setBusy("");
    } catch (e) { setMsg({ text: (e as Error).message, err: true }); setBusy(""); }
  };

  const count = files.reduce((n, f) => n + (f.as ? f.rows.length : 0), 0);
  return (
    <>
      <section>
        <h2>Kindle, Audible and Amazon purchases</h2>
        <p className="msg">
          Amazon has no connection an app can use, so this works from your own data export. On amazon.com go to Account, then <b>Request your data</b>, and ask for
          “Your Orders” (covers print and Kindle purchases) and “Audible”. Amazon emails a link to zip files, usually within a few days. Choose those zips here, or the CSV files inside them.
        </p>
        <p className="msg">The files are opened on this device; only the list of titles is sent to your bookshelf. Nothing goes on the shelf until you confirm it under Review.</p>
        <div className="field">
          <label htmlFor="export-files">Export zip or CSV files</label>
          <input id="export-files" type="file" accept=".zip,.csv" multiple disabled={!!busy} onChange={(e) => read(e.target.files, e.target)} />
        </div>
        {busy === "read" && <p className="msg" role="status">Opening the files…</p>}
        {files.map((f, i) => (
          <div className="item" key={f.name + i}>
            <div className="body">
              <b>{f.name.split("/").pop()}</b>
              <span className="msg">{f.rows.length ? `${f.rows.length} book${f.rows.length === 1 ? "" : "s"} found in ${f.total} rows. ` : ""}{f.note}</span>
              {f.rows.length > 0 && (
                <div className="row">
                  <label htmlFor={"as" + i}>Import as</label>
                  <select id={"as" + i} value={f.as} onChange={(e) => setFiles((fs) => fs.map((x, j) => (j === i ? { ...x, as: e.target.value as Pick["as"] } : x)))}>
                    {(Object.keys(SOURCE_LABEL) as ImportSource[]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
                    <option value="">Leave this file out</option>
                  </select>
                </div>
              )}
              {f.rows.length > 0 && <span className="msg">For example: {f.rows.slice(0, 3).map((r) => r.title).join("; ")}</span>}
            </div>
          </div>
        ))}
        {files.length > 0 && <div className="row"><button className="btn solid" disabled={!!busy || !count} onClick={queue}>Import {count} book{count === 1 ? "" : "s"}</button><button className="btn" disabled={!!busy} onClick={() => setFiles([])}>Clear</button></div>}
        {msg && <p className={"msg" + (msg.err ? " err" : "")} role="status">{msg.text}</p>}
      </section>
      {(left > 0 || busy === "lookup") && (
        <section>
          <h2>Looking up covers and details</h2>
          <progress value={Math.max(0, total - left)} max={Math.max(1, total)} style={{ width: "100%" }} />
          <p className="msg" role="status">{Math.max(0, total - left)} of {total} done, {left} to go. Keep this page open; it takes a few seconds per book.</p>
          <div className="row">
            {busy === "lookup"
              ? <button className="btn" onClick={() => { stop.current = true; }}>Pause</button>
              : <button className="btn solid" disabled={!!busy} onClick={() => lookUp(Math.max(total, left))}>Continue</button>}
          </div>
        </section>
      )}
    </>
  );
}
