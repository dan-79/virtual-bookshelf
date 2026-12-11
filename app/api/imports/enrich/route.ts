import { requireAdmin } from "@/lib/auth";
import { enrichBatch } from "@/lib/review";
import { getStore } from "@/lib/store";

export const maxDuration = 60;

/** Looks up the next few imported books. The admin page calls this repeatedly until nothing is left. */
export async function POST() {
  const no = await requireAdmin();
  if (no) return no;
  try {
    return Response.json(await enrichBatch(getStore(), 5));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
