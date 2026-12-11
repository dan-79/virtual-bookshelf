"use client";

import { FORMATS, FORMAT_LABEL, STATUSES, STATUS_LABEL, TOPICS, type BookInput, type Format, type Status } from "@/lib/types";

/** The editable fields of a book, shared by the review queue, the add form and the library list. */
export default function BookFields({ value, onChange, idp }: { value: BookInput; onChange: (v: BookInput) => void; idp: string }) {
  const set = (patch: Partial<BookInput>) => onChange({ ...value, ...patch });
  const read = (value.status ?? "read") === "read";
  const formats = value.formats ?? ["print"];
  const num = (v: string) => (v === "" ? null : Number(v));
  const toggle = (f: Format) => {
    const next = formats.includes(f) ? formats.filter((x) => x !== f) : [...formats, f];
    set({ formats: next.length ? next : formats });
  };
  return (
    <div className="grid">
      <div className="field wide"><label htmlFor={idp + "t"}>Title</label><input id={idp + "t"} value={value.title} onChange={(e) => set({ title: e.target.value })} /></div>
      <div className="field wide"><label htmlFor={idp + "a"}>Author</label><input id={idp + "a"} value={value.author ?? ""} onChange={(e) => set({ author: e.target.value })} /></div>
      <div className="field"><label htmlFor={idp + "s"}>Status</label>
        <select id={idp + "s"} value={value.status ?? "read"} onChange={(e) => set(e.target.value === "read" ? { status: "read" } : { status: e.target.value as Status, year_read: null })}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      {read && <div className="field"><label htmlFor={idp + "y"}>Year read</label><input id={idp + "y"} type="number" inputMode="numeric" min={1950} max={2100} value={value.year_read ?? ""} onChange={(e) => set({ year_read: num(e.target.value) })} /></div>}
      <div className="field"><label htmlFor={idp + "tp"}>Topic</label>
        <select id={idp + "tp"} value={value.topic ?? "Reference & Other"} onChange={(e) => set({ topic: e.target.value })}>
          {value.topic && !(TOPICS as readonly string[]).includes(value.topic) && <option>{value.topic}</option>}
          {TOPICS.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor={idp + "p"}>Pages</label><input id={idp + "p"} type="number" inputMode="numeric" min={1} value={value.pages ?? ""} onChange={(e) => set({ pages: num(e.target.value) })} /></div>
      <div className="field"><label htmlFor={idp + "yp"}>Published</label><input id={idp + "yp"} type="number" inputMode="numeric" value={value.year_published ?? ""} onChange={(e) => set({ year_published: num(e.target.value) })} /></div>
      <div className="wide row" role="group" aria-label="Formats owned and loved">
        {FORMATS.map((f) => <button type="button" key={f} className="btn small" aria-pressed={formats.includes(f)} onClick={() => toggle(f)}>{FORMAT_LABEL[f]}</button>)}
        <button type="button" className="btn small" aria-pressed={!!value.loved} onClick={() => set({ loved: !value.loved })}>♥ Loved it</button>
      </div>
      <div className="field wide"><label htmlFor={idp + "n"}>Your notes</label><textarea id={idp + "n"} placeholder="What stuck with you?" value={value.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></div>
    </div>
  );
}
