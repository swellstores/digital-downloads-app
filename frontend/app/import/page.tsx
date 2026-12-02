import { NotConnected } from "@/components/admin/bits";
import Import from "@/components/admin/import";
import { countOrders } from "@/lib/import";
import { pageAdmin } from "@/lib/page";

// Import: bring past buyers along when a store moves to Swell
export default async function ImportPage() {
  const admin = await pageAdmin();
  if (!admin) return <NotConnected />;
  const count = await countOrders(admin).catch(() => ({ orders: 0, with_access: 0 }));
  return <Import count={count} />;
}
