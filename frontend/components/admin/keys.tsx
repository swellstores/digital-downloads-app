"use client";

import { useState } from "react";
import type { KeyFilter, KeyRow, KeysData } from "@/lib/key-types";
import type { ProductOption } from "@/lib/types";
import { Badge, KeyBadge, number, Thumb } from "./bits";
import { DateText } from "./date";
import KeyImport from "./key-import";
import KeyPanel from "./key-panel";
import { K } from "./kit";
import { ListFoot, NoMatch, ProductChip, SearchField, useFilters } from "./list";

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

// Every license key the store has sold or has waiting, across its products. The products that use keys sit above
// the table and filter it; the filters live in the page address; a row opens the key in a panel over the list.
export default function Keys({ data, status, orderUrlBase, productsUrl }: { data: KeysData; status: KeyFilter; orderUrlBase: string; productsUrl: string }) {
  const { params, busy, search, setSearch, go, clear, refresh } = useFilters("/keys");
  const [open, setOpen] = useState<KeyRow | null>(null);
  const [importing, setImporting] = useState<{ product: ProductOption | null } | null>(null);
  const { list, products, product } = data;

  const searched = params.get("search") || "";
  if (!products.length && !list.counts.all && !searched && !product) {
    return (
      <div className="card empty">
        <h3>No products use license keys yet</h3>
        <p>
          Open a product, go to its Digital delivery tab and turn on “Give buyers a license key”. Each purchase then gets a key, generated or from the keys you import.
        </p>
        <a className="btn" href={productsUrl} target="_blank" rel="noreferrer">
          Open products
        </a>
      </div>
    );
  }

  const rows = list.keys;
  const sellers = products.filter((p) => p.imported);
  // Import for the product in view, or for the only product that sells imported keys
  const startImport = () => setImporting({ product: product ?? (sellers.length === 1 ? sellers[0] : null) });
  const exportQuery = new URLSearchParams({ status, ...(product ? { product: product.id } : {}), ...(searched ? { search: searched } : {}) });
  const [emptyTitle, emptyText] = EMPTY[status];

  return (
    <>
      {products.length > 0 && (
        <div className="key-products">
          {products.map((p) => {
            const on = p.id === product?.id;
            return (
              <div key={p.id} className={`card key-product${on ? " on" : ""}`}>
                <button type="button" aria-pressed={on} title={on ? "Show every product's keys" : "Show only this product's keys"} onClick={() => go({ product: on ? null : p.id })}>
                  <Thumb src={p.image} />
                  <span className="grow">
                    <span className="ellipsis block" style={{ fontWeight: 500 }}>
                      {p.name}
                    </span>
                    <span className="row small muted">
                      {p.imported && p.left === 0 ? (
                        <Badge tone="danger">Sold out</Badge>
                      ) : p.imported && p.left <= data.low_stock ? (
                        <Badge tone="warn">{number(p.left)} left to sell</Badge>
                      ) : (
                        <span>{p.imported ? `${number(p.left)} left to sell` : "Generated for each purchase"} ·</span>
                      )}
                      <span>{number(p.sold)} sold</span>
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
        <div className="second small">
          Showing {products.length} of the {number(data.product_count)} products that use license keys. The table has every product&apos;s keys.
        </div>
      )}

      <div className="card">
        <div className="toolbar">
          <K as="swell-radio" appearance="segmented" aria-label="Status" value={status} on={{ change: (e) => go({ status: e.currentTarget.value }) }}>
            {FILTERS.map((f) => (
              <K as="swell-radio-option" key={f.value} value={f.value} data-on={f.value === status}>
                {f.label} <span data-count>{number(list.counts[f.value])}</span>
              </K>
            ))}
          </K>
          <SearchField label="Find a key" value={search} onChange={setSearch} />
          {product && <ProductChip name={product.name} onRemove={() => go({ product: null })} />}
          <span className="end">
            <a className="btn" href={`/app-api/admin/keys/export?${exportQuery}`} target="_blank" rel="noreferrer">
              Export
            </a>
            <K as="swell-button" onClick={startImport}>
              Import keys
            </K>
          </span>
        </div>

        {rows.length ? (
          <>
            <div className={`tbl-wrap${busy ? " busy" : ""}`}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="name">Key</th>
                    <th className="name hide-s">Product</th>
                    <th className="hide-m">Tier</th>
                    <th>Status</th>
                    <th className="hide-s">Order</th>
                    <th className="num hide-s">Devices</th>
                    <th className="hide-m">Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const sold = row.status !== "available";
                    const productName = row.product?.name ?? "Deleted product";
                    return (
                      <tr key={row.id} className="clickable" onClick={() => setOpen(row)}>
                        <td className="name">
                          <button type="button" className="rowlink mono ellipsis" onClick={(e) => (e.stopPropagation(), setOpen(row))}>
                            {row.key}
                          </button>
                          <div className="at-s ellipsis muted small">{productName}</div>
                        </td>
                        <td className="name hide-s">
                          <div className="cell">
                            <Thumb src={row.product?.image} />
                            <span className="ellipsis">{productName}</span>
                          </div>
                        </td>
                        <td className="hide-m">{row.tier || <span className="muted">–</span>}</td>
                        <td>
                          <KeyBadge status={row.status} />
                        </td>
                        <td className="hide-s">
                          {row.order_id ? (
                            <a className="linklike" href={`${orderUrlBase}${row.order_id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                              {row.order ? `#${row.order}` : "Open order"}
                            </a>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                        <td className="num hide-s">{sold ? row.device_limit ? `${row.devices.length} of ${row.device_limit}` : row.devices.length : <span className="muted">–</span>}</td>
                        <td className="hide-m muted">{sold && !row.date_expires ? "Never" : <DateText iso={sold ? row.date_expires : null} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ListFoot list={list} one="key" onPage={(page) => go({ page: String(page) })} />
          </>
        ) : searched || product ? (
          <NoMatch what={status === "all" ? "keys" : `${status === "assigned" ? "sold" : status} keys`} search={searched} all={list.counts.all} onAll={() => go({ status: "all" })} onClear={() => clear()} />
        ) : (
          <div className="empty">
            <h3>{emptyTitle}</h3>
            <p>{emptyText}</p>
            {status === "available" && (
              <div className="row">
                <K as="swell-button" onClick={startImport}>
                  Import keys
                </K>
              </div>
            )}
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
