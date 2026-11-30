import type { ComponentProps } from "@swell/apps-sdk/components";
import { AccessBadge, accessEnd, KeyList, LINE, ManageLink, MUTED, plural, ROOT, useCall, useLoad, type AccessItem } from "./lib/ui";

// The Downloads tab on a customer's page in the dashboard: everything they were given access to, newest first.
// Read-only: access is changed on the app's Buyers page.
export const config = {
  description: "What a customer has access to, in their Downloads tab",
  ui: true,
};

interface Context {
  record?: { id?: string };
}

export default function CustomerDownloads({ context, fetch }: ComponentProps<unknown, Context>) {
  const id = context?.record?.id;
  const call = useCall(fetch);
  const { data, error } = useLoad<{ items: AccessItem[]; more: boolean; manage_url: string }>(call, id ? `/customers/${id}` : null);

  if (!id) return <swell-text>Save the customer to see their downloads.</swell-text>;

  return (
    <div style={ROOT}>
      {error && <swell-status type="danger">{error}</swell-status>}
      {!data && !error && <swell-skeleton />}
      {data && !data.items.length && <swell-text>This customer hasn't bought anything digital.</swell-text>}
      {data && data.items.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {data.items.map((item) => (
            <li key={item.id} style={{ display: "grid", gap: "4px", padding: "10px 0", borderBottom: LINE }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <swell-text type="strong">
                  {item.product}
                  {item.variant ? ` · ${item.variant}` : ""}
                </swell-text>
                <AccessBadge status={item.status} />
              </div>
              <span style={{ color: MUTED }}>
                {item.order_number ? `Order #${item.order_number} · ` : ""}
                {plural(item.files.length, "file")} · {accessEnd(item)}
              </span>
              <KeyList keys={item.keys} />
            </li>
          ))}
        </ul>
      )}
      {data?.more && <swell-text type="caption">These are the newest {data.items.length}. The rest are in Digital downloads.</swell-text>}
      {data && <ManageLink href={data.manage_url} />}
    </div>
  );
}
