import { requireAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";

/** Where a book came from: the photos and purchase records it was confirmed from. Owner only; never shown on the shelf. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const no = await requireAdmin();
  if (no) return no;
  const items = await getStore().sourcesFor((await params).id);
  return Response.json({
    sources: items.map((q) => ({
      id: q.id, source: q.source, asset_id: q.asset_id, photo_url: q.photo_url ?? null,
      detected_title: q.detected_title, detected_author: q.detected_author,
      bought: q.proposal._bought ?? null, gift: !!q.proposal._gift, queued_at: q.created_at, added_at: q.reviewed_at,
    })),
  });
}
