import { requireAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";
import { approveItem } from "@/lib/review";
import type { Book } from "@/lib/types";

export const maxDuration = 120;

export async function GET() {
  const no = await requireAdmin();
  if (no) return no;
  const store = getStore();
  const [items, lastRun] = await Promise.all([store.listQueue("pending"), store.lastRun()]);
  return Response.json({ items, lastRun });
}

/**
 * Confirm or dismiss several review-queue entries at once.
 * Body: { action: "approve" | "reject", ids: string[], defaults?: book fields applied to every entry, books?: { [id]: book fields for one entry } }
 * A per-entry value wins over the shared defaults, which win over what the import proposed.
 */
export async function POST(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const body = await req.json();
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 200) : [];
  if (!ids.length) return Response.json({ error: "No entries chosen" }, { status: 400 });
  const approve = body.action !== "reject";
  const store = getStore();
  const reviewed_at = new Date().toISOString();
  const done: string[] = [], books: Book[] = [], failed: { id: string; error: string }[] = [];

  const shelf = approve ? await store.listBooks() : [];
  const one = async (id: string) => {
    try {
      const item = await store.getQueue(id);
      if (!item || item.status !== "pending") return void done.push(id); // already handled elsewhere
      if (approve) {
        const book = await approveItem(store, item, { ...(body.defaults ?? {}), ...(body.books?.[id] ?? {}) }, shelf);
        if (!books.some((b) => b.id === book.id)) books.push(book);
      } else await store.updateQueue(id, { status: "rejected", reviewed_at });
      done.push(id);
    } catch (e) {
      failed.push({ id, error: (e as Error).message });
    }
  };
  // One at a time, so two entries for the same book in one press cannot both be added.
  for (const id of ids) await one(id);
  return Response.json({ done, books, failed });
}
