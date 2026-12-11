import { requireAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";
import { cleanBookInput } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const no = await requireAdmin();
  if (no) return no;
  const patch = cleanBookInput(await req.json());
  if ("title" in patch && !patch.title) return Response.json({ error: "A title is required" }, { status: 400 });
  return Response.json(await getStore().updateBook((await params).id, patch));
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const no = await requireAdmin();
  if (no) return no;
  await getStore().deleteBook((await params).id);
  return Response.json({ ok: true });
}
