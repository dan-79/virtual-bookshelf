import { passwordOk, startSession } from "@/lib/auth";

export async function POST(req: Request) {
  const { password } = await req.json().catch(() => ({ password: "" }));
  // A fixed pause blunts password guessing.
  await new Promise((r) => setTimeout(r, 600));
  if (typeof password !== "string" || !passwordOk(password)) return Response.json({ error: "Wrong password" }, { status: 401 });
  await startSession();
  return Response.json({ ok: true });
}
