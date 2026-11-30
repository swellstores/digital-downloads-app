import { NotConnected } from "@/components/admin/bits";
import Buyers from "@/components/admin/buyers";
import { dashUrl } from "@/lib/admin";
import { buyerQueryFrom, listBuyers, listDownloads } from "@/lib/buyers";
import { pageAdmin } from "@/lib/page";

type Search = Record<string, string | string[] | undefined>;

// Buyers: who has access to what, or every download (?view=log), for the filters in the address. Rendered on the
// server.
export default async function BuyersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const admin = await pageAdmin();
  if (!admin) return <NotConnected />;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }
  const query = buyerQueryFrom(params);
  const orderUrlBase = dashUrl(admin.context, "orders/");
  // The keys make each view start fresh: a search typed in one means nothing to the other
  if (params.get("view") === "log") return <Buyers key="log" log={await listDownloads(admin, query)} orderUrlBase={orderUrlBase} />;

  const [access, product] = await Promise.all([
    listBuyers(admin, query),
    // The product's name, for the filter's chip
    query.product ? admin.backend.get<{ id: string; name?: string }>(`/products/${query.product}`, { fields: "id,name" }).catch(() => null) : null,
  ]);
  return <Buyers key="access" access={access} status={query.status} product={query.product ? (product?.name ?? "Deleted product") : null} orderUrlBase={orderUrlBase} />;
}
