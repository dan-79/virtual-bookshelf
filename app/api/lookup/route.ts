import { requireAdmin } from "@/lib/auth";
import { proposeBook } from "@/lib/importer";
import { sameBook } from "@/lib/lookup";
import { getStore } from "@/lib/store";

/** Look a title up and return a filled-in proposal (cover stored, spine colour set) for the add-a-book form. */
export async function GET(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const u = new URL(req.url), title = u.searchParams.get("title")?.trim() ?? "", author = u.searchParams.get("author")?.trim() ?? "";
  if (!title) return Response.json({ error: "A title is required" }, { status: 400 });
  const store = getStore();
  const proposal = await proposeBook(store, title, author);
  const dup = (await store.listBooks()).find((b) => sameBook(proposal, b));
  return Response.json({ proposal, duplicate: dup ? { id: dup.id, title: dup.title } : null });
}
