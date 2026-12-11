import { requireAdmin } from "@/lib/auth";
import { approveItem } from "@/lib/review";
import { getStore } from "@/lib/store";

/** Confirm or dismiss one review-queue entry. Confirming is the only way a queued book reaches the shelf. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const no = await requireAdmin();
  if (no) return no;
  const { id } = await params;
  const body = await req.json();
  const store = getStore();
  const item = await store.getQueue(id);
  if (!item || item.status !== "pending") return Response.json({ error: "That entry was already handled" }, { status: 409 });
  if (body.action === "reject") {
    await store.updateQueue(id, { status: "rejected", reviewed_at: new Date().toISOString() });
    return Response.json({ ok: true });
  }
  try {
    return Response.json({ ok: true, book: await approveItem(store, item, body.book ?? {}, await store.listBooks()) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
