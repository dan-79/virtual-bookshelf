import * as THREE from "three";
import { NARRATIVE_TOPICS } from "@/lib/types";
import { hash, sur, type ShelfBook } from "./model";

/* Drawn textures, ported from the approved prototype: spines in the cover's colour with typography, a drawn cover fallback, oak and page edges. */

/**
 * The two spine typefaces. They are bundled with the site under generated names, so the
 * name to hand the canvas is read from the page's font variables.
 */
const famCache: Record<string, string> = {};
function fam(variable: string, fallback: string) {
  return (famCache[variable] ??= (typeof document !== "undefined" && getComputedStyle(document.documentElement).getPropertyValue(variable).trim()) || fallback);
}
export const serifFam = () => fam("--font-playfair", '"Playfair Display", Georgia, serif');
export const sansFam = () => fam("--font-franklin", '"Libre Franklin", "Helvetica Neue", Arial, sans-serif');
/** Every face and weight the canvas draws with, for loading before the first draw. */
export const canvasFonts = (): [string, number][] => [[serifFam(), 700], [sansFam(), 700], [sansFam(), 500]];

type G = CanvasRenderingContext2D;
const cv = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const hsl = (h: number, s: number, l: number) => `hsl(${h},${s}%,${l}%)`;

export function palette(b: ShelfBook) {
  const light = b.l > 58;
  return {
    base: hsl(b.h, b.s, b.l), ink: light ? "#1d1410" : "#f4ead6",
    alt: light ? hsl(b.h, Math.max(b.s, 35), 28) : hsl((b.h + 335) % 360, Math.min(70, b.s + 25), b.l < 25 ? 64 : 82), altInk: light ? "#f4ead6" : "#1d1410",
  };
}
function fit(g: G, txt: string, fam: string, wt: number, max: number, len: number) {
  g.font = `${wt} ${max}px ${fam}`;
  const m = g.measureText(txt).width, s = m > len ? (max * len) / m : max;
  g.font = `${wt} ${s}px ${fam}`;
  return s;
}
function vline(g: G, txt: string, cx: number, cy: number, off: number) {
  g.save(); g.translate(cx, cy); g.rotate(Math.PI / 2); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, 0, off); g.restore();
}
function grain(g: G, w: number, h: number, n: number, a: number) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * a})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 3);
  }
}

/** Ink that reads on the given background pixels: near-black on light, warm white on dark. */
function inkFor(g: G, x: number, y: number, w: number, h: number) {
  const d = g.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data;
  let lum = 0;
  for (let i = 0; i < d.length; i += 4) lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return lum / (d.length / 4) > 150 ? { ink: "#17181b", light: true } : { ink: "#f6f3ec", light: false };
}

/**
 * A book's spine. Its ground is the cover's own edge colours (the `strip` image, a few soft
 * bands sampled where the jacket wraps round), or the cover's edge colour alone until that
 * loads. Over it: the title set vertically, the author's surname, and a hairline, in one
 * restrained face per book, the way a publisher's spine is set.
 */
export function spineTex(b: ShelfBook, strip?: CanvasImageSource | null) {
  const w = Math.round(b.th * 256), h = Math.round(b.hh * 256), c = cv(w, h), g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = hsl(b.h, b.s, b.l); g.fillRect(0, 0, w, h);
  if (strip) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; try { g.drawImage(strip, 0, 0, w, h); } catch { /* keep the flat colour */ } }
  let ink = "#f6f3ec", light = false;
  try { ({ ink, light } = inkFor(g, 0, Math.round(h * 0.1), w, Math.round(h * 0.75))); } catch { ({ ink, light } = b.l > 58 ? { ink: "#17181b", light: true } : { ink: "#f6f3ec", light: false }); }
  // Even the ground out a little so lettering reads over busy cover edges.
  g.fillStyle = light ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.2)"; g.fillRect(0, 0, w, h);

  const serif = NARRATIVE_TOPICS.includes(b.topic);
  const fam = serif ? serifFam() : sansFam(), wt = 700;
  const title = !serif && b.t.length <= 22 ? b.t.toUpperCase() : b.t, author = sur(b.a).toUpperCase();
  g.fillStyle = ink;
  if (b.th > 0.5) {
    // Wide spines read across: author over a hairline, then the title stacked.
    g.textAlign = "center"; g.textBaseline = "middle";
    fit(g, author, sansFam(), 500, w * 0.13, w * 0.76); g.globalAlpha = 0.85; g.fillText(author, w / 2, h * 0.085); g.globalAlpha = 1;
    g.fillRect(w * 0.3, h * 0.125, w * 0.4, 1.5);
    const words = title.split(" "), sizes = words.map((x) => fit(g, x, fam, wt, w * 0.3, w * 0.8)), tot = sizes.reduce((n, s) => n + s * 1.12, 0), k = Math.min(1, (h * 0.56) / tot);
    let y = h * 0.19;
    words.forEach((x, i) => { const s = sizes[i] * k; g.font = `${wt} ${s}px ${fam}`; y += s * 0.56; g.fillText(x, w / 2, y); y += s * 0.56; });
  } else {
    const y0 = h * 0.07, y1 = h * 0.7, L = y1 - y0;
    g.font = `${wt} ${w * 0.44}px ${fam}`;
    const m = g.measureText(title).width;
    if (m > L * 1.5 && w >= 84 && title.includes(" ")) {
      const ws = title.split(" ");
      let cut = 1, best = 1e9;
      for (let i = 1; i < ws.length; i++) { const d = Math.abs(ws.slice(0, i).join(" ").length - title.length / 2); if (d < best) { best = d; cut = i; } }
      const a = ws.slice(0, cut).join(" "), z = ws.slice(cut).join(" "), s = Math.min(fit(g, a, fam, wt, w * 0.3, L), fit(g, z, fam, wt, w * 0.3, L));
      g.font = `${wt} ${s}px ${fam}`;
      vline(g, a, w / 2, (y0 + y1) / 2, -s * 0.6); vline(g, z, w / 2, (y0 + y1) / 2, s * 0.6);
    } else { fit(g, title, fam, wt, w * 0.44, L); vline(g, title, w / 2, (y0 + y1) / 2, 0); }
    g.globalAlpha = 0.82;
    fit(g, author, sansFam(), 500, Math.min(24, w * 0.28), h * 0.17); vline(g, author, w / 2, h * 0.815, 0);
    g.globalAlpha = 1;
  }
  g.globalAlpha = 0.7; g.fillRect(w * 0.3, h * 0.945, w * 0.4, 1.5); g.globalAlpha = 1;
  if (b.loved) { g.fillStyle = "#e5484d"; g.font = `${Math.min(w * 0.36, 26)}px serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("♥", w / 2, h * 0.03 + 8); }
  // The roll of the spine: darker into the joints, a faint highlight off-centre.
  let s = g.createLinearGradient(0, 0, w, 0);
  s.addColorStop(0, "rgba(0,0,0,.34)"); s.addColorStop(0.12, "rgba(0,0,0,0)"); s.addColorStop(0.36, "rgba(255,255,255,.07)"); s.addColorStop(0.82, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,.36)");
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, "rgba(0,0,0,.2)"); s.addColorStop(0.03, "rgba(0,0,0,0)"); s.addColorStop(0.975, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,.24)");
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  return tex(c);
}

/** Used only when a book has no cover image, or its image fails to load. */
export function coverTex(b: ShelfBook) {
  const w = 512, h = Math.round((512 * b.hh) / b.dd), c = cv(w, h), g = c.getContext("2d")!, P = palette(b), [fam, wt] = [hash(b.a) % 2 ? serifFam() : sansFam(), 700] as [string, number], n = hash(b.t);
  let s = g.createLinearGradient(0, 0, w, h);
  s.addColorStop(0, hsl(b.h, b.s, Math.min(96, b.l + 7))); s.addColorStop(1, hsl(b.h, b.s, Math.max(4, b.l - 9)));
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = P.alt; g.lineWidth = 5; g.globalAlpha = 0.9;
  const cy = h * 0.64;
  if (/Fiction|Fantasy|Thriller|Stories|Children/.test(b.topic)) { g.beginPath(); g.arc(w * 0.5, cy, w * 0.24, 0, 7); g.fill(); g.fillStyle = hsl(b.h, b.s, Math.max(4, b.l - 16)); for (let i = 0; i < 5; i++) g.fillRect(0, cy + 20 + i * 34, w, 10 + i * 5); }
  else if (/History|Memoir|Philosophy/.test(b.topic)) { for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(w / 2, cy + w * 0.2, w * (0.1 + i * 0.055), Math.PI, 0); g.stroke(); } g.fillRect(w * 0.1, cy + w * 0.2, w * 0.8, 6); }
  else if (/Science|Health|Psychology/.test(b.topic)) { for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(w / 2, cy, w * 0.34, w * 0.11, (i * Math.PI) / 4 + n, 0, 7); g.stroke(); } g.beginPath(); g.arc(w / 2, cy, 16, 0, 7); g.fill(); }
  else if (/Business|Reference|Craft/.test(b.topic)) { g.save(); g.beginPath(); g.rect(w * 0.12, cy - w * 0.26, w * 0.76, w * 0.52); g.clip(); for (let i = -8; i < 16; i++) { g.beginPath(); g.moveTo(i * 52, cy + w * 0.3); g.lineTo(i * 52 + w * 0.5, cy - w * 0.3); g.lineWidth = 18; g.stroke(); } g.restore(); }
  else if (/Art|Music|Food|Travel/.test(b.topic)) { for (let i = 0; i < 26; i++) { const a = (Math.sin(i * 0.9 + n) * 0.5 + 0.5) * (Math.sin(i * 0.33 + n * 0.7) * 0.4 + 0.6) * w * 0.36 + 10; g.fillRect(w * 0.12 + i * ((w * 0.76) / 26), cy - a / 2, (w * 0.76) / 26 - 5, a); } }
  else { g.font = `${wt} ${w * 0.62}px ${fam}`; g.textAlign = "center"; g.textBaseline = "middle"; g.globalAlpha = 0.3; g.fillText(b.t.replace(/^(The|A) /, "")[0] ?? "", w / 2, cy); }
  g.globalAlpha = 1; g.fillStyle = P.ink; g.textAlign = "left"; g.textBaseline = "alphabetic";
  const words = b.t.split(" "), lines: string[] = [];
  let size = w * 0.15;
  g.font = `${wt} ${size}px ${fam}`;
  let cur = "";
  words.forEach((x) => { const t = cur ? cur + " " + x : x; if (g.measureText(t).width > w * 0.82 && cur) { lines.push(cur); cur = x; } else cur = t; });
  lines.push(cur);
  const widest = Math.max(...lines.map((x) => g.measureText(x).width));
  size *= Math.min(1, (w * 0.82) / widest, (h * 0.3) / (lines.length * size * 1.05));
  g.font = `${wt} ${size}px ${fam}`;
  lines.forEach((x, i) => g.fillText(x, w * 0.09, h * 0.1 + size * (i + 0.85) * 1.05));
  g.font = `500 ${w * 0.06}px ${sansFam()}`; g.fillText(b.a.toUpperCase(), w * 0.09, h * 0.94);
  grain(g, w, h, 5000, 0.05);
  s = g.createLinearGradient(0, 0, w, 0);
  s.addColorStop(0, "rgba(0,0,0,.4)"); s.addColorStop(0.035, "rgba(0,0,0,.05)"); s.addColorStop(0.05, "rgba(255,255,255,.14)"); s.addColorStop(0.075, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,.12)");
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  return tex(c);
}

export function woodTex(base: string, dark: string, n: number) {
  const c = cv(1024, 256), g = c.getContext("2d")!;
  g.fillStyle = base; g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < n; i++) {
    const y = Math.random() * 256, a = Math.random() * 7, f = Math.random() * 0.012 + 0.002, p = Math.random() * 6;
    g.strokeStyle = `rgba(${dark},${Math.random() * 0.22})`; g.lineWidth = Math.random() * 2.6 + 0.3;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 16) g.lineTo(x, y + Math.sin(x * f + p) * a);
    g.stroke();
  }
  grain(g, 1024, 256, 3000, 0.05);
  return tex(c);
}

export function pagesTex() {
  const c = cv(64, 64), g = c.getContext("2d")!;
  g.fillStyle = "#efe6d2"; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 2) { g.fillStyle = `rgba(90,70,40,${0.08 + Math.random() * 0.2})`; g.fillRect(i, 0, 1, 64); }
  return tex(c);
}
