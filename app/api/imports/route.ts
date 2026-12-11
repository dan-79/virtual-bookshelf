import { requireAdmin } from "@/lib/auth";
import type { ImportRow } from "@/lib/exports";
import { queueImportRows } from "@/lib/review";
import { getStore } from "@/lib/store";

export const maxDuration = 60;
const SOURCES = ["kindle", "audible", "amazon"];

/** Receives the list of books the admin page read out of an Amazon export and queues them, not yet looked up. */
export async function POST(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const body = await req.json().catch(() => null);
  const rows: ImportRow[] = (Array.isArray(body?.rows) ? body.rows : [])
    .filter((r: any) => r && SOURCES.includes(r.source) && typeof r.asin === "string" && typeof r.title === "string" && r.asin && r.title.trim())
    .slice(0, 5000)
    .map((r: any) => ({ source: r.source, asin: r.asin.slice(0, 20), title: r.title.trim().slice(0, 300), author: String(r.author ?? "").slice(0, 200), year: Number.isFinite(Number(r.year)) && r.year ? Number(r.year) : null }));
  if (!rows.length) return Response.json({ error: "No books found in that file" }, { status: 400 });
  return Response.json(await queueImportRows(getStore(), rows));
}
