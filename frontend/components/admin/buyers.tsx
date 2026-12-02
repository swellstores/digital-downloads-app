"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { BuyerList, BuyerRow, BuyerStatus, DownloadList } from "@/lib/buyer-types";
import { PAGE_SIZE } from "@/lib/types";
import { AccessBadge, Badge, Email, formatDate, formatDateTime } from "./bits";
import BuyerPanel from "./buyer-panel";
import { K } from "./kit";
import "./buyers.css";
import { PLACES } from "@/lib/labels";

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
  const router = useRouter();
  const params = useSearchParams();
  const [busy, startTransition] = useTransition();
  const [search, setSearch] = useState(params.get("search") || "");
  const [open, setOpen] = useState<BuyerRow | null>(null);
  const view = log ? "log" : "access";

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "" || (key === "status" && value === "active")) next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => router.replace(`/buyers${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  // Each view starts clean: the other's filters mean nothing to it
  const show = (next: string) => startTransition(() => router.replace(next === "log" ? "/buyers?view=log" : "/buyers", { scroll: false }));
  const refresh = () => startTransition(() => router.refresh());

  useEffect(() => {
    if (search === (params.get("search") || "")) return;
    const timer = setTimeout(() => go({ search }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const list = access ?? log!;
  const shown = access ? access.buyers.length : log!.downloads.length;
  const searched = Boolean(params.get("search") || product);
  const first = (list.page - 1) * PAGE_SIZE + 1;
  const hint = access ? "Email address or order number" : "Order number";
  const order = (id: string, number: string | null) => (
    <a className="linklike" href={`${orderUrlBase}${id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
      {number ? `#${number}` : "Order"}
    </a>
  );

  return (
    <>
      <div className="card">
        <div className="toolbar">
          <K as="swell-radio" appearance="segmented" aria-label="View" value={view} on={{ change: (e) => show(e.currentTarget.value) }}>
            <K as="swell-radio-option" value="access" data-on={view === "access"}>
              Access
            </K>
            <K as="swell-radio-option" value="log" data-on={view === "log"}>
              Download log
            </K>
          </K>
          {access && (
            <K as="swell-radio" appearance="segmented" aria-label="Access" value={status} on={{ change: (e) => go({ status: e.currentTarget.value }) }}>
              {STATUSES.map((s) => (
                <K as="swell-radio-option" key={s.value} value={s.value} data-on={s.value === status}>
                  {s.label} <span className="muted">{access.counts[s.value]}</span>
                </K>
              ))}
            </K>
          )}
          <div className="search">
            <K as="swell-input" type="search" placeholder={hint} aria-label={hint} value={search} on={{ input: (e) => setSearch(e.currentTarget.value) }} />
          </div>
          {product && (
            <K as="swell-chip" on={{ remove: () => go({ product: null }) }}>
              {product}
            </K>
          )}
        </div>

        {shown ? (
          <div className={`tbl-wrap${busy ? " busy" : ""}`}>
            {access ? (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Buyer</th>
                    <th>Order</th>
                    <th>Product</th>
                    <th>Access</th>
                    <th className="num">Downloads</th>
                    <th>Access ends</th>
                    <th>Last download</th>
                  </tr>
                </thead>
                <tbody>
                  {access.buyers.map((row) => (
                    <tr key={row.id} className="clickable" onClick={() => setOpen(row)}>
                      <td>
                        <div className="buyer-cell">
                          <div className="buyer-name">
                            <button type="button" className="rowlink" onClick={(e) => (e.stopPropagation(), setOpen(row))}>
                              {row.name ?? (row.email ? <Email value={row.email} /> : "Unknown buyer")}
                            </button>
                            {row.guest && <Badge>Guest</Badge>}
                          </div>
                          {row.name && row.email && (
                            <div className="muted small ellipsis">
                              <Email value={row.email} />
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="nowrap">{order(row.order_id, row.order_number)}</td>
                      <td>
                        <div className="buyer-cell">
                          <span className="ellipsis block">{row.product}</span>
                          {row.variant && <span className="muted small">Only {row.variant}</span>}
                        </div>
                      </td>
                      <td>
                        <AccessBadge status={row.status} />
                      </td>
                      <td className="num">{row.downloads ? row.downloads.toLocaleString("en-US") : <span className="muted">0</span>}</td>
                      <td className="nowrap">{row.expires ? formatDate(row.expires) : <span className="muted">{row.subscription ? "With the subscription" : "Never"}</span>}</td>
                      <td className="nowrap muted">{formatDate(row.last_download) || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>File</th>
                    <th>Order</th>
                    <th>From</th>
                  </tr>
                </thead>
                <tbody>
                  {log!.downloads.map((row) => (
                    <tr key={row.id}>
                      <td className="nowrap">{formatDateTime(row.date)}</td>
                      <td>{row.file}</td>
                      <td className="nowrap">{order(row.order_id, row.order_number)}</td>
                      <td>
                        <span className="row">
                          {PLACES[row.place ?? ""] ?? <span className="muted">–</span>}
                          {row.retry && (
                            <span title="Downloaded again within 30 minutes, so it didn't count against the limit">
                              <Badge>Retry</Badge>
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : searched || (access && access.counts.all > 0) ? (
          <div className="empty">
            <h3>Nothing matches</h3>
            <p className="muted">{access ? "Try another search, or look under All." : "Search the log by order number."}</p>
          </div>
        ) : access ? (
          <div className="empty">
            <h3>No buyers yet</h3>
            <p className="muted" style={{ maxWidth: 480 }}>
              Buyers appear here after an order with a digital product is paid. Add a file or a link to a product, then place a test order to see it.
            </p>
            <div className="row" style={{ marginTop: 8 }}>
              <Link className="btn" href="/files">
                Add files
              </Link>
            </div>
          </div>
        ) : (
          <div className="empty">
            <h3>No downloads yet</h3>
            <p className="muted">Every download shows here, newest first.</p>
          </div>
        )}
        {list.pages > 1 && (
          <div className="tbl-foot">
            <span>
              {first}–{first + shown - 1} of {list.count.toLocaleString("en-US")}
            </span>
            <span className="row">
              <K as="swell-button" size="small" variant="secondary" disabled={list.page <= 1 || undefined} onClick={() => go({ page: String(list.page - 1) })}>
                Previous
              </K>
              <K as="swell-button" size="small" variant="secondary" disabled={list.page >= list.pages || undefined} onClick={() => go({ page: String(list.page + 1) })}>
                Next
              </K>
            </span>
          </div>
        )}
      </div>

      {open && <BuyerPanel key={open.id} row={open} orderUrl={`${orderUrlBase}${open.order_id}`} onClose={() => setOpen(null)} onChanged={refresh} />}
    </>
  );
}
