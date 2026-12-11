import Bookshelf from "@/components/shelf/Bookshelf";
import { isAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [books, admin] = await Promise.all([getStore().listBooks(), isAdmin()]);
  return <Bookshelf initial={books} isAdmin={admin} />;
}
