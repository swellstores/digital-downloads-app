import { NotConnected } from "@/components/admin/bits";
import Files from "@/components/admin/files";
import { dashUrl } from "@/lib/admin";
import { fileQueryFrom, listFiles, productOption, storageReady } from "@/lib/files";
import { pageAdmin } from "@/lib/page";
import { PRODUCT_FIELDS } from "@/lib/admin";

type Search = Record<string, string | string[] | undefined>;

// Files: the list for the filters in the address, rendered on the server
export default async function FilesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const admin = await pageAdmin();
  if (!admin) return <NotConnected />;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }
  const query = fileQueryFrom(params);
  const [list, ready, product] = await Promise.all([
    listFiles(admin, query),
    storageReady(admin.req).catch(() => false),
    query.product ? admin.backend.get<any>(`/products/${query.product}`, { fields: PRODUCT_FIELDS }).catch(() => null) : null,
  ]);
  return (
    <Files
      list={list}
      kind={query.kind ?? "all"}
      product={product ? productOption(product) : null}
      storageReady={ready}
      settingsUrl={dashUrl(admin.context, `apps/${admin.context.appId}`)}
      productUrlBase={dashUrl(admin.context, "products/")}
    />
  );
}
