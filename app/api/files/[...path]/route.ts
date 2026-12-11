import { promises as fs } from "node:fs";
import path from "node:path";
import { isAdmin } from "@/lib/auth";
import { LOCAL_DIR, supabaseConfigured } from "@/lib/store";

/** Serves files for the local stand-in store only. With Supabase, files come from Supabase Storage. */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path;
  if (supabaseConfigured() || parts.length !== 2 || !["covers", "photos"].includes(parts[0]) || !/^[\w-]+\.jpg$/.test(parts[1])) return new Response("Not found", { status: 404 });
  if (parts[0] === "photos" && !(await isAdmin())) return new Response("Not found", { status: 404 });
  try {
    const data = await fs.readFile(path.join(LOCAL_DIR, "files", parts[0], parts[1]));
    return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
