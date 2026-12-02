import { NotConnected } from "@/components/admin/bits";
import Keys from "@/components/admin/keys";
import { dashUrl } from "@/lib/admin";
import { keyQueryFrom, keysPage } from "@/lib/keys";
import { pageAdmin } from "@/lib/page";

type Search = Record<string, string | string[] | undefined>;

// License keys: the products that use them and the keys for the filters in the address, rendered on the server
export default async function KeysPage({ searchParams }: { searchParams: Promise<Search> }) {
  const admin = await pageAdmin();
  if (!admin) return <NotConnected />;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }
  const query = keyQueryFrom(params);
  return <Keys data={await keysPage(admin, query)} status={query.status} orderUrlBase={dashUrl(admin.context, "orders/")} productsUrl={dashUrl(admin.context, "products")} />;
}
