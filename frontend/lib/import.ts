import { deliverablesPath } from "../../functions/lib/catalog";
import { getOrder, grantOrder, listGrants } from "../../functions/lib/grants";
import type { Order } from "../../functions/lib/types";
import { mapLimit } from "../../functions/lib/util";
import { isId, productLite, PRODUCT_FIELDS, type Admin } from "./admin";
import { productOption } from "./files";
import type { BuyerRow, ImportResult, OrdersBatch, OrdersCount, ProductMatches } from "./import-types";
import { fail, sha256 } from "./swell";

// Giving past buyers their downloads when a store moves to Swell.
// - Orders brought over by the dashboard's "Migrate to Swell" are written as history, so nothing ran for them: no
//   access, no email. giveOrdersAccess goes through them and gives each its downloads.
// - Buyers from a platform Migrate doesn't read (Gumroad, Payhip, SendOwl…) come from a CSV. Each becomes a paid
//   order in the store's history, written the way Migrate writes one ($migrate: no charge, no stock change, no
//   order email, no other app's order handlers), and then gets its downloads like any order.
// Both run in small batches the page sends one after another, so each request stays short.

const ORDERS_PER_BATCH = 5;
export const BUYERS_PER_BATCH = 10;

// Products that deliver something: they have files or links, or give a license key
async function digitalProductIds({ backend, context }: Admin): Promise<string[]> {
  const [files, licensed] = await Promise.all([
    backend.get<{ results: { parent_id: string }[] }>(deliverablesPath(context), { limit: 1000, fields: "parent_id" }),
    backend.get<{ results: { id: string }[] }>("/products", { where: { [`$app.${context.appId}.license_enabled`]: true }, limit: 200, fields: "id" }),
  ]);
  return [...new Set([...(files?.results ?? []).map((f) => f.parent_id), ...(licensed?.results ?? []).map((p) => p.id)])].filter(isId);
}

const paidWith = (productIds: string[]) => ({ "items.product_id": { $in: productIds }, paid: true, canceled: { $ne: true } });

export async function countOrders(admin: Admin): Promise<OrdersCount> {
  const productIds = await digitalProductIds(admin);
  if (!productIds.length) return { orders: 0, with_access: 0 };
  const [orders, granted] = await Promise.all([
    admin.backend.get<{ count: number }>("/orders", { where: paidWith(productIds), limit: 1, fields: "id" }),
    admin.backend.get<{ count: number }>("/orders", { where: { ...paidWith(productIds), [`$app.${admin.context.appId}.access_status`]: { $in: ["granted", "revoked"] } }, limit: 1, fields: "id" }),
  ]);
  return { orders: orders?.count ?? 0, with_access: granted?.count ?? 0 };
}

/**
 * Checks the next few paid orders, oldest first, and gives access to those without it. `after` is the last order
 * checked (its date and id), so a run can go on from where it stopped.
 */
export async function giveOrdersAccess(admin: Admin, body: { after?: unknown; email?: unknown }): Promise<OrdersBatch> {
  const productIds = await digitalProductIds(admin);
  if (!productIds.length) return { checked: 0, granted: 0, next: null };
  const after = typeof body.after === "string" && !Number.isNaN(Date.parse(body.after)) ? body.after : null;
  const page = await admin.backend.get<{ results: Order[] }>("/orders", {
    where: { ...paidWith(productIds), ...(after ? { date_created: { $gt: after } } : {}) },
    sort: "date_created asc",
    limit: ORDERS_PER_BATCH,
  });
  const orders = page?.results ?? [];
  let granted = 0;
  for (const order of orders) {
    const had = await listGrants(admin.req, { order_id: order.id }, 1);
    if (had.length) continue;
    // Only orders that never got their email are emailed, and only when asked
    const result = await grantOrder(admin.req, order, body.email === true ? { notify: "if_new" } : {});
    if (result?.grants.length) granted++;
  }
  const last = orders.at(-1);
  return { checked: orders.length, granted, next: orders.length === ORDERS_PER_BATCH && last?.date_created ? last.date_created : null };
}

const plain = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// What each product text of a CSV is in this store: a SKU, then an address (slug), then an exact name
export async function matchProducts({ backend }: Admin, texts: unknown): Promise<ProductMatches> {
  if (!Array.isArray(texts)) fail("Send the products to match");
  const wanted = [...new Set((texts as unknown[]).map((t) => String(t ?? "").trim()).filter(Boolean))].slice(0, 200);
  const out: ProductMatches = Object.fromEntries(wanted.map((t) => [t, null]));
  if (!wanted.length) return out;
  const slugs = wanted.map((t) => plain(t).replace(/ /g, "-"));
  const [bySku, bySlug, byName] = await Promise.all([
    backend.get<{ results: any[] }>("/products", { where: { sku: { $in: [...wanted, ...wanted.map((t) => t.toUpperCase())] } }, limit: 200, fields: PRODUCT_FIELDS }),
    backend.get<{ results: any[] }>("/products", { where: { slug: { $in: slugs } }, limit: 200, fields: PRODUCT_FIELDS }),
    backend.get<{ results: any[] }>("/products", { where: { name: { $in: wanted } }, limit: 200, fields: PRODUCT_FIELDS }),
  ]);
  for (const text of wanted) {
    const key = plain(text);
    const hit =
      (bySku?.results ?? []).find((p) => plain(String(p.sku ?? "")) === key) ??
      (bySlug?.results ?? []).find((p) => plain(String(p.slug ?? "")) === key) ??
      (byName?.results ?? []).find((p) => plain(String(p.name ?? "")) === key);
    if (hit) out[text] = productOption(hit);
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function accountFor({ backend }: Admin, email: string, name?: string): Promise<string> {
  const found = await backend.get<{ results: { id: string }[] }>("/accounts", { where: { email }, limit: 1, fields: "id" });
  if (found?.results?.[0]) return found.results[0].id;
  const [first, ...rest] = (name ?? "").trim().split(/\s+/).filter(Boolean);
  // No welcome email: they bought somewhere else, long ago
  try {
    const created = await backend.post<{ id: string }>("/accounts", { email, ...(first ? { first_name: first, last_name: rest.join(" ") || undefined } : {}), $notify: false });
    return created.id;
  } catch (error) {
    // Another row of the same batch, for the same buyer, made the account a moment ago
    const again = await backend.get<{ results: { id: string }[] }>("/accounts", { where: { email }, limit: 1, fields: "id" });
    if (again?.results?.[0]) return again.results[0].id;
    throw error;
  }
}

/**
 * One batch of CSV buyers. Each row becomes a paid order in the store's history and gets its downloads. A row
 * imported before (the same buyer, product and date) is left as it is, so a file can be sent again safely.
 */
export async function importBuyers(admin: Admin, body: { rows?: unknown; email?: unknown }): Promise<ImportResult> {
  const { backend, context, req } = admin;
  const rows = Array.isArray(body.rows) ? (body.rows as BuyerRow[]).slice(0, BUYERS_PER_BATCH) : [];
  if (!rows.length) fail("Send the buyers to import");
  const result: ImportResult = { added: 0, kept: 0, failed: [] };
  const productIds = [...new Set(rows.map((r) => r.product_id).filter(isId))];
  const products = await backend.get<{ results: any[] }>("/products", { where: { id: { $in: productIds } }, limit: productIds.length || 1, fields: `${PRODUCT_FIELDS},price` });
  const productOf = new Map((products?.results ?? []).map((p) => [p.id, p]));

  // A few rows at a time: each takes several saves, and an order save is slow
  await mapLimit(rows, 3, async (row) => {
    const line = Number(row.line) || 0;
    try {
      const email = String(row.email ?? "").trim().toLowerCase();
      const product = productOf.get(row.product_id);
      if (!EMAIL.test(email)) throw new Error("The email address isn't valid");
      if (!product) throw new Error("The product isn't in the store");
      const variant = isId(row.variant_id) ? productLite(product).variants.find((v) => v.id === row.variant_id) : undefined;
      const date = row.date && !Number.isNaN(Date.parse(row.date)) ? new Date(row.date).toISOString() : null;
      // The same purchase always gets the same id, so importing a file twice adds nothing
      const sourceId = `${context.appId}:${(await sha256(`${email}|${product.id}|${variant?.id ?? ""}|${date ?? ""}`)).slice(0, 32)}`;
      const existing = await backend.get<{ results: { id: string }[] }>("/orders", { where: { migration_source_id: sourceId }, limit: 1, fields: "id" });
      if (existing?.results?.[0]) {
        result.kept++;
        return;
      }
      const accountId = await accountFor(admin, email, row.name);
      const itemId = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const created = await backend.post<{ id: string }>("/orders", {
        // History, as Migrate to Swell writes it: nothing runs on it (no charge, no stock change, no order email)
        $migrate: true,
        migration_source_id: sourceId,
        account_id: accountId,
        // Nobody signed in to this store to place it, so its downloads go by email, never into an account
        guest: true,
        ...(date ? { date_created: date } : {}),
        items: [
          {
            id: itemId,
            product_id: product.id,
            product_name: product.name,
            ...(variant ? { variant_id: variant.id, variant: { name: variant.name } } : {}),
            quantity: 1,
            price: 0,
            price_total: 0,
            quantity_delivered: 1,
            quantity_deliverable: 0,
          },
        ],
        item_quantity: 1,
        item_quantity_delivered: 1,
        item_quantity_deliverable: 0,
        sub_total: 0,
        grand_total: 0,
        payment_total: 0,
        refund_total: 0,
        payment_balance: 0,
        payment_marked: true,
        delivery_marked: true,
        paid: true,
        delivered: true,
        // What "Complete" needs when the order is next saved: not on hold, and never canceled (empty, not false)
        hold: false,
        closed: false,
        status: "complete",
        notes: "Imported by Digital Downloads from another platform",
      });
      const order = await getOrder(req, created.id);
      if (!order) throw new Error("The order couldn't be saved");
      const key = typeof row.key === "string" && row.key.trim() ? row.key.trim().slice(0, 200) : null;
      const granted = await grantOrder(req, order, { ...(body.email === true ? { notify: "always" as const } : {}), ...(key ? { keys: { [order.items?.[0]?.id ?? itemId]: [key] } } : {}) });
      if (!granted?.grants.length) throw new Error("The product has no files, links or license keys to give");
      result.added++;
    } catch (error) {
      result.failed.push({ line, reason: (error as Error).message.split("\n").pop()!.slice(0, 200) });
    }
  });
  result.failed.sort((a, b) => a.line - b.line);
  return result;
}

// Kept so pages can show whether anything was imported before
export async function importedCount({ backend, context }: Pick<Admin, "backend" | "context">): Promise<number> {
  const page = await backend
    .get<{ count: number }>("/orders", { where: { migration_source_id: { $regex: `^${context.appId}:` } }, limit: 1, fields: "id" })
    .catch(() => null);
  return page?.count ?? 0;
}


