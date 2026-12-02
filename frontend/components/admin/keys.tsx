"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { KeyFilter, KeyRow, KeysData } from "@/lib/key-types";
import { PAGE_SIZE, type ProductOption } from "@/lib/types";
import { Badge, formatDate, KeyBadge, Thumb } from "./bits";
import KeyImport from "./key-import";
import KeyPanel from "./key-panel";
import { K } from "./kit";
import "./keys.css";

const FILTERS: { value: KeyFilter; label: string }[] = [
  { value: "assigned", label: "Sold" },
  { value: "available", label: "Available" },
  { value: "revoked", label: "Revoked" },
  { value: "all", label: "All" },
];

// What an empty list says under each status, when nothing is filtered
const EMPTY: Record<KeyFilter, [string, string]> = {
  assigned: ["No keys sold yet", "A buyer's key shows here as soon as their order is paid."],
  available: ["No keys waiting to be sold", "Import the keys you have, and each purchase gets one of them."],
  revoked: ["No revoked keys", "A key you revoke stops working, and stays here so you can restore it."],
  all: ["No license keys yet", "Keys show here when you import them, and when an order is paid."],
};

const number = (value: number) => value.toLocaleString("en-US");

// Every license key the store has sold or has waiting, across its products. The products that use keys sit above
// the table and filter it; the filters live in the page address; a row opens the key in a panel over the list.
export default function Keys({ data, status, orderUrlBase, productsUrl }: { data: KeysData; status: KeyFilter; orderUrlBase: string; productsUrl: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, startTransition] = useTransition();
  const [search, setSearch] = useState(params.get("search") || "");
  const [open, setOpen] = useState<KeyRow | null>(null);
  const [importing, setImporting] = useState<{ product: ProductOption | null } | null>(null);
  const { list, products, product } = data;

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => router.replace(`/keys${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  const refresh = () => startTransition(() => router.refresh());

  useEffect(() => {
    if (search === (params.get("search") || "")) return;
    const timer = setTimeout(() => go({ search }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const searched = params.get("search") || "";
  if (!products.length && !list.counts.all && !searched && !product) {
    return (
      <div className="card empty">
        <h3>No products use license keys yet</h3>
        <p className="muted" style={{ maxWidth: 480 }}>
          Open a product, go to its Digital delivery tab and turn on “Give buyers a license key”. Each purchase then gets a key, generated or from the keys you import.
        </p>
        <a className="btn" style={{ marginTop: 8 }} href={productsUrl} target="_blank" rel="noreferrer">
          Open products
        </a>
      </div>
    );
  }

  const rows = list.keys;
  const first = (list.page - 1) * PAGE_SIZE + 1;
  const sellers = products.filter((p) => p.imported);
  // Import for the product in view, or for the only product that sells imported keys
  const startImport = () => setImporting({ product: product ?? (sellers.length === 1 ? sellers[0] : null) });
  const exportQuery = new URLSearchParams({ status, ...(product ? { product: product.id } : {}), ...(searched ? { search: searched } : {}) });
  const [emptyTitle, emptyText] = searched || product ? ["Nothing matches", "Try another search, or look under All."] : EMPTY[status];

  return (
    <>
      {products.length > 0 && (
        <div className="key-products">
          {products.map((p) => {
            const on = p.id === product?.id;
            return (
              <div key={p.id} className={`key-product${on ? " on" : ""}`}>
                <button type="button" className="key-product-main" aria-pressed={on} title={on ? "Show every product's keys" : "Show only this product's keys"} onClick={() => go({ product: on ? null : p.id })}>
                  <Thumb src={p.image} />
                  <span className="grow">
                    <span className="strong ellipsis block">{p.name}</span>
                    <span className="muted small block">{p.imported ? "Imported keys" : "Generated for each purchase"}</span>
                    <span className="row small">
                      {p.imported &&
                        (p.left === 0 ? (
                          <Badge tone="danger">Sold out</Badge>
                        ) : p.left <= data.low_stock ? (
                          <Badge tone="warn">{number(p.left)} left to sell</Badge>
                        ) : (
                          <span>{number(p.left)} left to sell</span>
                        ))}
                      <span className="muted">{number(p.sold)} sold</span>
                    </span>
                  </span>
                </button>
                {p.imported && (
                  <K as="swell-button" size="small" variant="secondary" onClick={() => setImporting({ product: p })}>
                    Import keys
                  </K>
                )}
              </div>
            );
          })}
        </div>
      )}
      {data.product_count > products.length && (
        <div className="muted small">
          Showing {products.length} of the {number(data.product_count)} products that use license keys. The table has every product&apos;s keys.
        </div>
      )}

      <div className="card">
        <div className="toolbar">
          <K as="swell-radio" appearance="segmented" aria-label="Status" value={status} on={{ change: (e) => go({ status: e.currentTarget.value }) }}>
            {FILTERS.map((f) => (
              <K as="swell-radio-option" key={f.value} value={f.value} data-on={f.value === status}>
                {f.label} <span className="muted">{number(list.counts[f.value])}</span>
              </K>
            ))}
          </K>
          <div className="search">
            <K as="swell-input" type="search" placeholder="Find a key" aria-label="Find a key" value={search} on={{ input: (e) => setSearch(e.currentTarget.value) }} />
          </div>
          {product && (
            <K as="swell-chip" on={{ remove: () => go({ product: null }) }}>
              {product.name}
            </K>
          )}
          <span className="grow" />
          <a className="btn" href={`/app-api/admin/keys/export?${exportQuery}`} target="_blank" rel="noreferrer">
            Export
          </a>
          <K as="swell-button" onClick={startImport}>
            Import keys
          </K>
        </div>

        {!rows.length ? (
          <div className="empty">
            <h3>{emptyTitle}</h3>
            <p className="muted">{emptyText}</p>
            {status === "available" && !searched && (
              <div className="row" style={{ marginTop: 8 }}>
                <K as="swell-button" onClick={startImport}>
                  Import keys
                </K>
              </div>
            )}
          </div>
        ) : (
          <div className={`tbl-wrap${busy ? " busy" : ""}`}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Product</th>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Devices</th>
                  <th>Expires</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const sold = row.status !== "available";
                  return (
                    <tr key={row.id} className="clickable" onClick={() => setOpen(row)}>
                      <td>
                        <button type="button" className="rowlink mono" onClick={(e) => (e.stopPropagation(), setOpen(row))}>
                          {row.key}
                        </button>
                      </td>
                      <td>
                        <div className="product-cell">
                          <Thumb src={row.product?.image} />
                          <span style={{ minWidth: 0 }}>
                            <span className="ellipsis block">{row.product?.name ?? "Deleted product"}</span>
                            {row.tier && <span className="muted small">{row.tier}</span>}
                          </span>
                        </div>
                      </td>
                      <td>
                        <KeyBadge status={row.status} />
                      </td>
                      <td className="nowrap">
                        {row.order_id ? (
                          <a className="linklike" href={`${orderUrlBase}${row.order_id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                            {row.order ? `#${row.order}` : "Open order"}
                          </a>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="nowrap tabular">{sold ? row.device_limit ? `${row.devices.length} of ${row.device_limit}` : row.devices.length : <span className="muted">–</span>}</td>
                      <td className="nowrap muted">{sold ? formatDate(row.date_expires) || "Never" : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="tbl-foot">
            <span>
              {first}–{first + rows.length - 1} of {number(list.count)}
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

      {open && <KeyPanel key={open.id} row={open} orderUrl={(id) => `${orderUrlBase}${id}`} onClose={() => setOpen(null)} onChanged={refresh} />}
      {importing && (
        <KeyImport product={importing.product} products={products} complete={data.product_count <= products.length} onClose={() => setImporting(null)} onDone={refresh} />
      )}
    </>
  );
}
