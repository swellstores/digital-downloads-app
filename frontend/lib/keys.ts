import { digitalConfig } from "../../functions/lib/access";
import { isUniqueViolation } from "../../functions/lib/errors";
import { keyActivationLimit, keysPath, listKeys, normalizeInstance, normalizeKey, removeActivation } from "../../functions/lib/licenses";
import { getSettings } from "../../functions/lib/settings";
import type { DigitalConfig, LicenseKey } from "../../functions/lib/types";
import { mapLimit } from "../../functions/lib/util";
import { escapeRegex, isId, PRODUCT_FIELDS, requireId, requireText, type Admin } from "./admin";
import { toCsv } from "./csv";
import { productOption } from "./files";
import { IMPORT_BATCH, type ImportResult, type KeyChange, type KeyFilter, type KeyProduct, type KeyRow, type KeysData } from "./key-types";
import { fail } from "./swell";
import { PAGE_SIZE, type ProductOption } from "./types";

// License keys across the store's products: the list for the License keys page, importing keys to sell, revoking
// and restoring one key, and the export. Keys are sold and checked by functions/lib/licenses, which this builds on.

type Reader = Pick<Admin, "backend" | "context" | "req">;
type Counted<T> = { count: number; results: T[] };

const STATUSES = ["assigned", "available", "revoked"] as const;
// Products in the strip above the table
const STRIP = 12;
// Ids in one query: a read's query travels in its address, which has a length limit
const CHUNK = 50;
const READ_MAX = 1000;
export const EXPORT_MAX = 5000;

// A product with its license settings (PRODUCT_FIELDS includes the app's own values)
interface Keyed {
  option: ProductOption;
  config: DigitalConfig;
}

const keyed = (product: any, appId: string): Keyed => ({ option: productOption(product), config: digitalConfig(product, appId) });

export interface KeyQuery {
  status: KeyFilter;
  search?: string;
  product?: string;
  page: number;
}

export function keyQueryFrom(params: URLSearchParams): KeyQuery {
  const status = params.get("status");
  const search = params.get("search")?.trim().slice(0, 100) || undefined;
  return {
    // Sold keys first. A search looks through every key until a status is chosen, so a key is found wherever it is.
    status: status === "all" || STATUSES.some((s) => s === status) ? (status as KeyFilter) : search ? "all" : "assigned",
    search,
    product: isId(params.get("product")) ? params.get("product")! : undefined,
    page: Math.max(Number(params.get("page")) || 1, 1),
  };
}

// The product and search filters, without the status
function baseWhere(query: KeyQuery): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  if (query.product) where.product_id = query.product;
  if (query.search) {
    // By the form keys are looked up by (no spaces, upper case): a whole key matches exactly, part of one matches
    // the keys that start with it. Keys saved before key_lookup existed are found by their exact text, as findKey does.
    where.$or = [{ key_lookup: { $regex: `^${escapeRegex(normalizeKey(query.search))}` } }, { key: query.search }];
  }
  return where;
}

const whereOf = (query: KeyQuery) => (query.status === "all" ? baseWhere(query) : { ...baseWhere(query), status: query.status });
// Newest sale first; unsold keys by when they were imported
const sortOf = (query: KeyQuery) => (query.status === "assigned" ? "date_assigned desc" : "date_created desc");

// Imported keys of a product that nobody has bought, for any of its variants: what checkout can still sell
// (poolWhere in functions/lib/licenses, without its variant part)
const unsoldWhere = (productId: string) => ({ product_id: productId, source: "pool", status: "available", claims: 0 });

function changeOf(key: LicenseKey): KeyChange {
  const expired = key.status === "assigned" && key.date_expires && new Date(key.date_expires).getTime() <= Date.now();
  return {
    status: expired ? "expired" : key.status,
    devices: (key.activations ?? []).map((a) => ({ id: a.instance_id, name: a.name ?? null, date: a.date_created ?? null })),
  };
}

function keyRow(key: LicenseKey, product: Keyed | undefined, order: string | null): KeyRow {
  return {
    id: key.id,
    key: key.key,
    product_id: key.product_id,
    product: product ? { id: product.option.id, name: product.option.name, image: product.option.image } : null,
    tier: key.tier ?? (key.variant_id ? (product?.option.variants.find((v) => v.id === key.variant_id)?.name ?? null) : null),
    imported: key.source === "pool",
    ...changeOf(key),
    order_id: key.order_id ?? null,
    order,
    // From the product's settings today, as the license API counts it; the key's own when the product is gone
    device_limit: product ? keyActivationLimit(product.config, key.variant_id, key.seats ?? 1) : (key.activation_limit ?? null),
    date_assigned: key.date_assigned ?? null,
    date_expires: key.date_expires ?? null,
  };
}

async function byIds<T extends { id: string }>({ backend }: Reader, path: string, ids: (string | null | undefined)[], fields: string): Promise<Map<string, T>> {
  const unique = [...new Set(ids.filter(isId))];
  const chunks = Array.from({ length: Math.ceil(unique.length / CHUNK) }, (_, i) => unique.slice(i * CHUNK, (i + 1) * CHUNK));
  const pages = await mapLimit(chunks, 6, (chunk) => backend.get<Counted<T>>(path, { where: { id: { $in: chunk } }, limit: chunk.length, fields }));
  return new Map(pages.flatMap((page) => page?.results ?? []).map((record) => [record.id, record]));
}

// Keys as rows: each with its product and its order's number. `known` are products already read.
async function keyRows(admin: Reader, keys: LicenseKey[], known = new Map<string, Keyed>()): Promise<KeyRow[]> {
  const [products, orders] = await Promise.all([
    byIds<any>(
      admin,
      "/products",
      keys.map((key) => key.product_id).filter((id) => !known.has(id)),
      PRODUCT_FIELDS,
    ),
    byIds<{ id: string; number?: string }>(
      admin,
      "/orders",
      keys.map((key) => key.order_id),
      "id,number",
    ),
  ]);
  const all = new Map(known);
  for (const product of products.values()) all.set(product.id, keyed(product, admin.context.appId));
  return keys.map((key) => keyRow(key, all.get(key.product_id), orders.get(key.order_id ?? "")?.number ?? null));
}

// Everything the License keys page shows for the filters in its address
export async function keysPage(admin: Reader, query: KeyQuery): Promise<KeysData> {
  const { backend, context, req } = admin;
  const path = keysPath(context);
  const base = baseWhere(query);
  const count = (where: Record<string, unknown>) => backend.get<{ count: number }>(path, { where, limit: 1, fields: "id" }).then((r) => r?.count ?? 0);
  // The list counts its own status; two more counts give the rest, the last one by subtraction
  const [first, second, third] = STATUSES.filter((status) => status !== query.status);

  const [page, firstCount, secondCount, enabled, everyKey, settings, picked] = await Promise.all([
    backend.get<Counted<LicenseKey>>(path, { where: whereOf(query), limit: PAGE_SIZE, page: query.page, sort: sortOf(query) }),
    count({ ...base, status: first }),
    count({ ...base, status: second }),
    backend.get<Counted<any>>("/products", { where: { [`$app.${context.appId}.license_enabled`]: true }, limit: STRIP, sort: "name asc", fields: PRODUCT_FIELDS }),
    // Every key's product and status, to count what each product has sold and has left without a read per product
    backend.get<Counted<LicenseKey>>(path, { limit: READ_MAX, fields: "product_id,status,source,claims" }),
    getSettings(req),
    query.product ? backend.get<any>(`/products/${query.product}`, { fields: PRODUCT_FIELDS }).catch(() => null) : null,
  ]);

  const total = page?.count ?? 0;
  const counts = { [first]: firstCount, [second]: secondCount } as Record<KeyFilter, number>;
  if (third) {
    counts.all = total;
    counts[third] = Math.max(total - firstCount - secondCount, 0);
  } else {
    counts[query.status] = total;
    counts.all = total + firstCount + secondCount;
  }

  const strip = (enabled?.results ?? []).map((product) => keyed(product, context.appId));
  const known = new Map(strip.map((product) => [product.option.id, product]));
  if (picked) known.set(picked.id, keyed(picked, context.appId));

  const sold = new Map<string, number>();
  const left = new Map<string, number>();
  const tally = async () => {
    const keys = everyKey?.results ?? [];
    if ((everyKey?.count ?? 0) <= keys.length) {
      for (const key of keys) {
        if (key.status === "assigned") sold.set(key.product_id, (sold.get(key.product_id) ?? 0) + 1);
        else if (key.source === "pool" && key.status === "available" && !key.claims) left.set(key.product_id, (left.get(key.product_id) ?? 0) + 1);
      }
      return;
    }
    // More keys than one read holds: each product is counted on its own
    await Promise.all(
      strip.flatMap(({ option, config }) => [
        count({ product_id: option.id, status: "assigned" }).then((n) => sold.set(option.id, n)),
        ...(config.license_source === "pool" ? [count(unsoldWhere(option.id)).then((n) => left.set(option.id, n))] : []),
      ]),
    );
  };
  const [rows] = await Promise.all([keyRows(admin, page?.results ?? [], known), tally()]);

  return {
    list: { keys: rows, count: total, page: query.page, pages: Math.max(Math.ceil(total / PAGE_SIZE), 1), counts },
    products: strip.map(({ option, config }): KeyProduct => ({ ...option, imported: config.license_source === "pool", left: left.get(option.id) ?? 0, sold: sold.get(option.id) ?? 0 })),
    product_count: enabled?.count ?? strip.length,
    low_stock: settings.licenses.low_stock_threshold ?? 0,
    product: picked ? productOption(picked) : null,
  };
}

// ----- one key -----

async function requireKey({ backend, context }: Reader, id: string): Promise<{ path: string; key: LicenseKey }> {
  const path = `${keysPath(context)}/${requireId(id)}`;
  const key = await backend.get<LicenseKey | null>(path);
  if (!key) fail("That key no longer exists", 404);
  return { path, key: key as LicenseKey };
}

// Stops one sold key working. Marked as revoked on its own, so restoring its order's access doesn't bring it back.
export async function revokeKey(admin: Reader, id: string): Promise<KeyChange> {
  const { path, key } = await requireKey(admin, id);
  if (key.status !== "assigned") fail("Only a sold key can be revoked");
  return changeOf(await admin.backend.put<LicenseKey>(path, { status: "revoked", reason: "admin" }));
}

export async function restoreKey(admin: Reader, id: string): Promise<KeyChange> {
  const { path, key } = await requireKey(admin, id);
  if (key.status !== "revoked") fail("This key isn't revoked");
  return changeOf(await admin.backend.put<LicenseKey>(path, { status: "assigned", reason: null }));
}

// Frees one of the key's devices, so the buyer can activate another
export async function removeDevice(admin: Reader, id: string, device: unknown): Promise<KeyChange> {
  const { key } = await requireKey(admin, id);
  const updated = await removeActivation(admin.req, key, normalizeInstance(requireText(device, "a device", 500)));
  return changeOf(updated ?? key);
}

// Only an imported key nobody has bought: a sold key is revoked instead, so its order keeps its record
export async function deleteKey(admin: Reader, id: string) {
  const { path, key } = await requireKey(admin, id);
  if (key.status !== "available" || key.claims) fail("A sold key can't be deleted. Revoke it instead.");
  await admin.backend.delete(path);
}

// ----- import -----

/**
 * Adds keys to sell for a product: `keys` is up to IMPORT_BATCH of them, and the page sends a long list in several
 * requests. Keys that are already there (for any product) are skipped, compared by key_lookup, as the product page's
 * own import does (functions/product-actions.ts): keys differing only in case or spaces would validate as one another.
 */
export async function importKeys(admin: Reader, body: any): Promise<ImportResult> {
  const { backend, context, req } = admin;
  const productId = requireId(body.product_id, "product");
  const sent: unknown[] = Array.isArray(body.keys) ? body.keys : [];
  if (sent.length > IMPORT_BATCH) fail(`Send up to ${IMPORT_BATCH} keys at a time`);
  const byLookup = new Map<string, string>();
  for (const value of sent) {
    const key = typeof value === "string" ? value.trim() : "";
    if (!key) continue;
    if (key.length > 200) fail("A license key can be up to 200 characters");
    if (!byLookup.has(normalizeKey(key))) byLookup.set(normalizeKey(key), key);
  }
  if (!byLookup.size) fail("Paste at least one key, one per line");

  const lookups = [...byLookup.keys()];
  const chunks = Array.from({ length: Math.ceil(lookups.length / CHUNK) }, (_, i) => lookups.slice(i * CHUNK, (i + 1) * CHUNK));
  const [product, ...found] = await Promise.all([
    backend.get<any>(`/products/${productId}`, { fields: PRODUCT_FIELDS }),
    ...chunks.map((chunk) => listKeys(req, { key_lookup: { $in: chunk } }, chunk.length)),
  ]);
  if (!product) fail("That product no longer exists", 404);
  const variantId = isId(body.variant_id) ? body.variant_id : null;
  if (variantId && !productOption(product).variants.some((v) => v.id === variantId)) fail("That variant isn't one of this product's");

  const existing = new Set(found.flat().map((key) => key.key_lookup));
  let imported = 0;
  await mapLimit(
    lookups.filter((lookup) => !existing.has(lookup)),
    10,
    async (lookup) => {
      try {
        await backend.post(keysPath(context), {
          key: byLookup.get(lookup),
          key_lookup: lookup,
          product_id: productId,
          // Left out rather than null, so the keys for any variant can be found with $exists
          ...(variantId ? { variant_id: variantId } : {}),
          source: "pool",
          status: "available",
          claims: 0,
        });
        imported++;
      } catch (error) {
        // The same text as a key saved before key_lookup existed
        if (!isUniqueViolation(error, "key")) throw error;
      }
    },
  );

  const left = await backend.get<{ count: number }>(keysPath(context), { where: unsoldWhere(productId), limit: 1, fields: "id" });
  return { imported, skipped: byLookup.size - imported, left: left?.count ?? 0 };
}

// ----- export -----

const LABEL: Record<KeyRow["status"], string> = { available: "Available", assigned: "Sold", revoked: "Revoked", expired: "Expired" };

// The keys matching the filters as a CSV file, newest first, up to EXPORT_MAX of them
export async function exportKeys(admin: Reader, query: KeyQuery): Promise<string> {
  const read = (page: number) => admin.backend.get<Counted<LicenseKey>>(keysPath(admin.context), { where: whereOf(query), limit: READ_MAX, page, sort: sortOf(query) });
  const first = await read(1);
  const pages = Math.min(Math.ceil((first?.count ?? 0) / READ_MAX), EXPORT_MAX / READ_MAX);
  const rest = await Promise.all(Array.from({ length: Math.max(pages - 1, 0) }, (_, i) => read(i + 2)));
  const rows = await keyRows(
    admin,
    [first, ...rest].flatMap((page) => page?.results ?? []),
  );
  return toCsv([
    ["Key", "Product", "Tier", "Status", "Order number", "Devices used", "Device limit", "Expires"],
    ...rows.map((row) => {
      const sold = row.status !== "available";
      return [row.key, row.product?.name, row.tier, LABEL[row.status], row.order, sold ? row.devices.length : null, sold ? (row.device_limit ?? "Unlimited") : null, row.date_expires?.slice(0, 10)];
    }),
  ]);
}
