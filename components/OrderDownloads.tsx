import type { ComponentProps } from "@swell/apps-sdk/components";
import { AccessBadge, accessEnd, formatDate, KeyList, LINE, ManageLink, MUTED, plural, ROOT, useCall, useLoad, type AccessItem } from "./lib/ui";

// The Digital delivery tab on an order's page in the dashboard: what the buyer got for each digital item, and how
// much of it they used. Read-only: access is changed from the order's Actions menu or on the app's Buyers page.
export const config = {
  description: "An order's files, downloads and license keys, in its Digital delivery tab",
  ui: true,
};

interface Context {
  record?: { id?: string };
}

export default function OrderDownloads({ context, fetch }: ComponentProps<unknown, Context>) {
  const id = context?.record?.id;
  const call = useCall(fetch);
  const { data, error } = useLoad<{ items: AccessItem[]; manage_url: string }>(call, id ? `/orders/${id}` : null);

  if (!id) return <swell-text>This order has no digital items.</swell-text>;

  return (
    <div style={ROOT}>
      {error && <swell-status type="danger">{error}</swell-status>}
      {!data && !error && <swell-skeleton />}
      {data && !data.items.length && <swell-text>This order has no digital items.</swell-text>}
      {data?.items.map((item) => (
        <section key={item.id} style={{ display: "grid", gap: "8px", paddingBottom: "12px", borderBottom: LINE }}>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <swell-text type="strong">
              {item.product}
              {item.variant ? ` · ${item.variant}` : ""}
            </swell-text>
            <AccessBadge status={item.status} />
            <span style={{ color: MUTED }}>
              {accessEnd(item)}
              {/* Purchases from before the app kept a date per file have one date for all of them */}
              {item.date_last_download && !item.files.some((file) => file.date_last_download) ? ` · Last download ${formatDate(item.date_last_download)}` : ""}
            </span>
          </div>
          {item.files.length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "4px" }}>
              {item.files.map((file) => (
                <li key={file.id} style={{ display: "flex", gap: "8px", justifyContent: "space-between", flexWrap: "wrap" }}>
                  <span>
                    {file.name}
                    {file.version ? <span style={{ color: MUTED }}> · {file.version}</span> : null}
                  </span>
                  <span style={{ color: MUTED }}>
                    {plural(file.downloads_used, "download")} used, {file.downloads_left === null ? "no limit" : `${file.downloads_left} left`}
                    {file.date_last_download ? ` · Last ${formatDate(file.date_last_download)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <KeyList keys={item.keys} />
        </section>
      ))}
      {data && <ManageLink href={data.manage_url} />}
    </div>
  );
}
