import sharp from "sharp";
import { randomUUID } from "node:crypto";
import type { Cover } from "./lookup";
import type { Store } from "./store";

/** A cover's spine strip lives beside it: ".../abc.jpg" has ".../abc-spine.jpg". */
export const spineUrl = (coverPath: string) => coverPath.replace(/\.jpg$/, "-spine.jpg");

/**
 * The colours a book's spine would plausibly carry, taken from the cover's left edge
 * (where the jacket wraps round) and reduced to a few soft bands. Tiny on purpose: the
 * shelf loads one per visible book.
 */
export async function spineStrip(coverJpeg: Buffer): Promise<Buffer> {
  const m = await sharp(coverJpeg).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  return sharp(coverJpeg)
    .extract({ left: 0, top: 0, width: Math.max(2, Math.round(w * 0.07)), height: h })
    .resize(8, 64, { fit: "fill", kernel: "cubic" })
    .jpeg({ quality: 84 })
    .toBuffer();
}

/** Store a prepared cover and its spine strip; returns the book fields to save. */
export async function saveCover(store: Store, cover: Cover, name: string = randomUUID()) {
  const cover_path = await store.saveFile("covers", `${name}.jpg`, cover.jpeg, "image/jpeg");
  await store.saveFile("covers", `${name}-spine.jpg`, await spineStrip(cover.jpeg), "image/jpeg");
  return { cover_path, cover_aspect: cover.aspect, spine_color: cover.spineColor };
}
