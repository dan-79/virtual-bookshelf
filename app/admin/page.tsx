import { SITE_NAME } from "@/lib/site";
import Admin from "@/components/admin/Admin";
import Login from "@/components/admin/Login";
import { isAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: `Manage books · ${SITE_NAME}`, robots: { index: false } };

export default async function AdminPage() {
  if (!(await isAdmin())) return <Login configured={!!(process.env.ADMIN_PASSWORD && process.env.SESSION_SECRET)} />;
  const store = getStore();
  const [books, queue, lastRun] = await Promise.all([store.listBooks(), store.listQueue("pending"), store.lastRun()]);
  return <Admin initialBooks={books} initialQueue={queue} initialRun={lastRun} canReadPhotos={!!process.env.ANTHROPIC_API_KEY} storeKind={store.kind} />;
}
