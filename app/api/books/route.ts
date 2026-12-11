import { requireAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";
import { cleanBookInput, type BookInput } from "@/lib/types";

export async function GET() {
  return Response.json(await getStore().listBooks());
}

export async function POST(req: Request) {
  const no = await requireAdmin();
  if (no) return no;
  const input = cleanBookInput(await req.json());
  if (!input.title) return Response.json({ error: "A title is required" }, { status: 400 });
  return Response.json(await getStore().insertBook(input as BookInput));
}
