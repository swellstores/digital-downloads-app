"use client";

import { useState } from "react";
import Link from "next/link";
import type { BuyerList, BuyerRow, BuyerStatus, DownloadList } from "@/lib/buyer-types";
import { PLACES } from "@/lib/labels";
import { AccessBadge, Badge, Email, number } from "./bits";
import BuyerPanel from "./buyer-panel";
import { DateText } from "./date";
import { K } from "./kit";
import { ListFoot, NoMatch, ProductChip, SearchField, useFilters } from "./list";

const STATUSES: { value: BuyerStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "revoked", label: "Revoked" },
  { value: "all", label: "All" },
];

// Who bought what, and whether they can still download it: one row per purchase, opened in a panel to manage its
// access. The other view is the download log. The filters live in the page address and the server sends the
// matching list; the page gives one of `access` and `log`.
export default function Buyers({
  access,
  log,
  status = "active",
  product,
  orderUrlBase,
}: {
  access?: BuyerList;
  log?: DownloadList;
  status?: BuyerStatus;
  product?: string | null;
  orderUrlBase: string;
}) {
  const { params, busy, search, setSearch, go, clear, refresh } = useFilters("/buyers");
  const [open, setOpen] = useState<BuyerRow | null>(null);
  const view = log ? "log" : "access";
  const searched = params.get("search") || "";
  const order = (id: string, number: string | null) => (
    <a className="linklike" href={`${orderUrlBase}${id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
      {number ? `#${number}` : "Order"}
    </a>
  );

  return (
    <>
      <div className="card">
        <div className="toolbar">
          {access && (
            <K as="swell-radio" appearance="segmented" aria-label="Access" value={status} on={{ change: (e) => go({ status: e.currentTarget.value === "active" ? null : e.currentTarget.value }) }}>
              {STATUSES.map((s) => (
                <K as="swell-radio-option" key={s.value} value={s.value} data-on={s.value === status}>
                  {s.label} <span data-count>{number(access.counts[s.value])}</span>
                </K>
              ))}
            </K>
          )}
          <SearchField label={access ? "Email address or order number" : "Order number"} value={search} onChange={setSearch} />
          {product && <ProductChip name={product} onRemove={() => go({ product: null })} />}
          <span className="end">
            {/* Each view starts clean: the other's filters mean nothing to it */}
            <K as="swell-radio" appearance="segmented" aria-label="View" value={view} on={{ change: (e) => clear(e.currentTarget.value === "log" ? "view=log" : "") }}>
              <K as="swell-radio-option" value="access" data-on={view === "access"}>
                Access
              </K>
              <K as="swell-radio-option" value="log" data-on={view === "log"}>
                Download log
              </K>
            </K>
          </span>
        </div>

        {access && access.buyers.length > 0 && (
          <>
            <div className={`tbl-wrap${busy ? " busy" : ""}`}>
              <table className="tbl even">
                <thead>
                  <tr>
                    <th className="name">Buyer</th>
                    <th className="text hide-m">Email</th>
                    <th className="hide-s">Order</th>
                    <th className="name hide-s">Product</th>
                    <th>Access</th>
                    <th className="num hide-s">Downloads</th>
                    <th className="hide-m">Access ends</th>
                    <th className="hide-m">Last download</th>
                  </tr>
                </thead>
                <tbody>
                  {access.buyers.map((row) => (
                    <tr key={row.id} className="clickable" onClick={() => setOpen(row)}>
                      <td className="name">
                        <div className="cell">
                          <button type="button" className="rowlink ellipsis" onClick={(e) => (e.stopPropagation(), setOpen(row))}>
                            {row.name ?? (row.email ? <Email value={row.email} /> : "Unknown buyer")}
                          </button>
                          {row.guest && <Badge>Guest</Badge>}
                        </div>
                        <div className="at-m ellipsis muted small">{row.name && <Email value={row.email} />}</div>
                        <div className="at-s muted small">
                          <div className="cell">
                            <span className="ellipsis">{row.product}</span>
                            {row.variant && <span>Only {row.variant}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="text hide-m muted">{row.name && row.email ? <Email value={row.email} /> : "–"}</td>
                      <td className="hide-s">{order(row.order_id, row.order_number)}</td>
                      <td className="name hide-s">
                        <div className="cell">
                          <span className="ellipsis">{row.product}</span>
                          {row.variant && <span className="muted hide-m">Only {row.variant}</span>}
                        </div>
                        {row.variant && <div className="at-m ellipsis muted small">Only {row.variant}</div>}
                      </td>
                      <td>
                        <AccessBadge status={row.status} />
                      </td>
                      <td className="num hide-s">{row.downloads ? number(row.downloads) : <span className="muted">0</span>}</td>
                      <td className="hide-m">{row.expires ? <DateText iso={row.expires} /> : <span className="muted">{row.subscription ? "With the subscription" : "Never"}</span>}</td>
                      <td className="hide-m muted">
                        <DateText iso={row.last_download} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ListFoot list={access} one="purchase" onPage={(page) => go({ page: String(page) })} />
          </>
        )}

        {log && log.downloads.length > 0 && (
          <>
            <div className={`tbl-wrap${busy ? " busy" : ""}`}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="name">File</th>
                    <th>Order</th>
                    <th className="hide-s">From</th>
                    <th className="hide-s">When</th>
                  </tr>
                </thead>
                <tbody>
                  {log.downloads.map((row) => {
                    const place = PLACES[row.place ?? ""];
                    const retry = row.retry && (
                      <span title="Downloaded again within 30 minutes, so it didn't count against the limit">
                        <Badge>Retry</Badge>
                      </span>
                    );
                    const when = <DateText iso={row.date} time />;
                    return (
                      <tr key={row.id}>
                        <td className="name">
                          {row.file}
                          <div className="at-s muted small">
                            {when}
                            {place && ` · ${place}`} {retry}
                          </div>
                        </td>
                        <td>{order(row.order_id, row.order_number)}</td>
                        <td className="hide-s">
                          <span className="cell">
                            {place ?? <span className="muted">–</span>}
                            {retry}
                          </span>
                        </td>
                        <td className="hide-s muted">{when}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ListFoot list={log} one="download" onPage={(page) => go({ page: String(page) })} />
          </>
        )}

        {log && !log.downloads.length && (searched ? <NoMatch what="downloads" search={searched} onClear={() => clear("view=log")} /> : <EmptyLog />)}
        {access &&
          !access.buyers.length &&
          (searched || product || access.counts.all > 0 ? (
            <NoMatch
              what={status === "all" ? "buyers" : `${status} buyers`}
              search={searched}
              all={access.counts.all}
              onAll={() => go({ status: "all" })}
              onClear={searched || product ? () => clear() : undefined}
            />
          ) : (
            <div className="empty">
              <h3>No buyers yet</h3>
              <p>Buyers appear here after an order with a digital product is paid.</p>
              <Link className="btn" href="/files">
                Add files
              </Link>
            </div>
          ))}
      </div>

      {open && <BuyerPanel key={open.id} row={open} orderUrl={`${orderUrlBase}${open.order_id}`} onClose={() => setOpen(null)} onChanged={refresh} />}
    </>
  );
}

function EmptyLog() {
  return (
    <div className="empty">
      <h3>No downloads yet</h3>
      <p>Every time a buyer downloads a file or opens a link, it shows here.</p>
    </div>
  );
}
