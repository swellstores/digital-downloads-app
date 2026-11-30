import type { SwellBackendAPI } from "@swell/apps-sdk";
import { deliverablesPath } from "../../functions/lib/catalog";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  createMultipartUpload,
  newObjectKey,
  openBucket,
  PART_SIZE,
  uploadPart,
  type Bucket,
} from "../../functions/lib/s3";
import { getSettings } from "../../functions/lib/settings";
import type { Deliverable } from "../../functions/lib/types";
import { escapeRegex, isId, productLite, productsById, PRODUCT_FIELDS, requireId, requireText, type Admin, type ProductLite } from "./admin";
import { appPath, fail } from "./swell";
import { PAGE_SIZE, type FileList, type FileMatch, type FileRow, type ProductOption } from "./types";

// Files and links across the store's products ("deliverables" in the data: a child collection of products), and
// uploads into the merchant's own bucket. Used by the Files page and by the product page's own Files field.

const DAY = 86_400_000;

export function fileType(name?: string | null) {
  const ext = name?.includes(".") ? name.split(".").pop() : "";
  return ext && ext.length <= 10 && /^[a-z0-9]+$/i.test(ext) ? ext.toUpperCase() : "";
}

function hostOf(url?: string | null) {
  try {
    return url ? new URL(url).host.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

export function fileRow(d: Deliverable & { date_created?: string }, product: ProductLite | undefined, downloads = 0): FileRow {
  const kind = d.source === "bucket" ? "file" : "link";
  return {
    id: d.id,
    product_id: d.parent_id ?? "",
    product: product ? { id: product.id, name: product.name, image: product.image } : null,
    variant_id: d.variant_id ?? null,
    variant: d.variant_id ? (product?.variants.find((v) => v.id === d.variant_id)?.name ?? null) : null,
    name: d.name,
    kind,
    filename: kind === "file" ? (d.filename ?? null) : null,
    type: kind === "file" ? fileType(d.filename ?? d.name) : hostOf(d.url),
    size: d.size ?? null,
    url: kind === "link" ? (d.url ?? null) : null,
    version: d.version ?? null,
    date_updated: d.date_updated ?? d.date_created ?? null,
    downloads,
    package: Boolean(d.package),
    platform: d.platform ?? null,
    changelog: d.changelog ?? null,
  };
}

// Downloads of each file in the last 30 days, from the download log (retries don't count)
export async function recentDownloads(backend: SwellBackendAPI, appId: string, fileIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!fileIds.length) return counts;
  const page = await backend
    .get<{ results: { deliverable_id: string; retry?: boolean }[] }>(`/apps/${appId}/download-events`, {
      where: { deliverable_id: { $in: fileIds }, date_created: { $gt: new Date(Date.now() - 30 * DAY).toISOString() } },
      fields: "deliverable_id,retry",
      limit: 1000,
    })
    .catch(() => null);
  for (const event of page?.results ?? []) {
    if (!event.retry) counts.set(event.deliverable_id, (counts.get(event.deliverable_id) ?? 0) + 1);
  }
  return counts;
}

export interface FileQuery {
  kind?: "file" | "link";
  search?: string;
  product?: string;
  page?: number;
}

export function fileQueryFrom(params: URLSearchParams): FileQuery {
  const kind = params.get("kind");
  return {
    kind: kind === "file" || kind === "link" ? kind : undefined,
    search: params.get("search")?.trim().slice(0, 100) || undefined,
    product: isId(params.get("product")) ? params.get("product")! : undefined,
    page: Math.max(Number(params.get("page")) || 1, 1),
  };
}

export async function listFiles({ backend, context }: Pick<Admin, "backend" | "context">, query: FileQuery): Promise<FileList> {
  const path = deliverablesPath(context);
  const base: Record<string, unknown> = {};
  if (query.product) base.parent_id = query.product;
  if (query.search) base.name = { $regex: escapeRegex(query.search), $options: "i" };
  const where = { ...base, ...(query.kind === "file" ? { source: "bucket" } : query.kind === "link" ? { source: { $ne: "bucket" } } : {}) };
  const page = query.page ?? 1;
  const count = (w: Record<string, unknown>) => backend.get<{ count: number }>(path, { where: w, limit: 1, fields: "id" }).then((r) => r?.count ?? 0);

  const [list, all, uploaded] = await Promise.all([
    backend.get<{ count: number; results: Deliverable[] }>(path, { where, limit: PAGE_SIZE, page, sort: "date_updated desc" }),
    count(base),
    count({ ...base, source: "bucket" }),
  ]);
  const rows = list?.results ?? [];
  const [products, downloads] = await Promise.all([
    productsById(backend, rows.map((d) => d.parent_id)),
    recentDownloads(
      backend,
      context.appId,
      rows.map((d) => d.id),
    ),
  ]);
  const total = list?.count ?? rows.length;
  return {
    files: rows.map((d) => fileRow(d, products.get(d.parent_id ?? ""), downloads.get(d.id) ?? 0)),
    count: total,
    page,
    pages: Math.max(Math.ceil(total / PAGE_SIZE), 1),
    counts: { all, file: uploaded, link: all - uploaded },
  };
}

export async function storageReady(req: SwellRequest): Promise<boolean> {
  return Boolean(openBucket((await getSettings(req)).storage));
}

async function requireBucket(req: SwellRequest): Promise<Bucket> {
  const bucket = openBucket((await getSettings(req)).storage);
  if (!bucket) fail("Connect your file storage in the app's settings first");
  return bucket as Bucket;
}

async function requireProduct(backend: SwellBackendAPI, id: unknown): Promise<any> {
  const product = await backend.get<any>(`/products/${requireId(id, "product")}`, { fields: PRODUCT_FIELDS });
  if (!product) fail("That product no longer exists", 404);
  return product;
}

export function productOption(product: any): ProductOption {
  const lite = productLite(product);
  return { id: lite.id, name: lite.name, sku: lite.sku, image: lite.image, ships: lite.ships, variants: lite.variants.map(({ id, name }) => ({ id, name })) };
}

// Products for a picker, by name or SKU
export async function searchProducts(backend: SwellBackendAPI, search: string): Promise<ProductOption[]> {
  const page = await backend.get<{ results: any[] }>("/products", { ...(search ? { search } : {}), limit: 8, fields: PRODUCT_FIELDS, sort: search ? undefined : "date_updated desc" });
  return (page?.results ?? []).map(productOption);
}

/**
 * A product that sells files shouldn't ask buyers for a shipping address. When a file or link is first added to a
 * product that ships and has no shipping weight, it becomes a Digital product (Swell's own type: no delivery). One
 * with a weight is meant to ship (a printed book that comes with its ebook) and is left alone.
 */
// Where a new file goes among its product's files: last
async function nextSort(backend: SwellBackendAPI, appId: string, productId: string): Promise<number> {
  const existing = await backend.get<{ count: number }>(`/products:apps.${appId}.deliverables`, { where: { parent_id: productId }, limit: 1, fields: "id" });
  return existing?.count ?? 0;
}

async function stopShipping(backend: SwellBackendAPI, appId: string, product: any): Promise<boolean> {
  if (product.delivery !== "shipment" || product.shipment_weight || !["physical", "standard"].includes(product.type ?? "standard")) return false;
  const existing = await backend.get<{ count: number }>(`/products:apps.${appId}.deliverables`, { where: { parent_id: product.id }, limit: 1, fields: "id" });
  // Only when this is the product's first file: a later one doesn't undo the merchant's own choice
  if ((existing?.count ?? 0) > 1) return false;
  await backend.put(`/products/${product.id}`, { type: "digital", delivery: null });
  return true;
}

export interface SavedFile {
  file: FileRow;
  // The product was switched to Digital, so checkout no longer asks for a shipping address
  now_digital: boolean;
}

export async function addLink({ backend, context }: Admin, body: any): Promise<SavedFile> {
  const product = await requireProduct(backend, body.product_id);
  const url = requireText(body.url, "the link", 2000);
  if (!/^https:\/\//i.test(url)) fail("Links must start with https://");
  const created = await backend.post<Deliverable>(deliverablesPath(context), {
    parent_id: product.id,
    name: requireText(body.name, "a name"),
    source: "link",
    url,
    sort: await nextSort(backend, context.appId, product.id),
    date_updated: new Date().toISOString(),
    ...(isId(body.variant_id) ? { variant_id: body.variant_id } : {}),
    ...(typeof body.version === "string" && body.version.trim() ? { version: body.version.trim().slice(0, 40) } : {}),
  });
  return { file: fileRow(created, productLite(product)), now_digital: await stopShipping(backend, context.appId, product) };
}

const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

export async function updateFile({ backend, context }: Admin, id: string, body: any): Promise<FileRow> {
  const path = `${deliverablesPath(context)}/${requireId(id)}`;
  const current = await backend.get<Deliverable>(path);
  if (!current) fail("That file no longer exists", 404);
  const values: Record<string, unknown> = {};
  if ("name" in body) values.name = requireText(body.name, "a name");
  if ("version" in body) values.version = text(body.version, 40);
  if ("variant_id" in body) values.variant_id = isId(body.variant_id) ? body.variant_id : null;
  if ("url" in body && current!.source !== "bucket") {
    const url = requireText(body.url, "the link", 2000);
    if (!/^https:\/\//i.test(url)) fail("Links must start with https://");
    values.url = url;
  }
  if ("package" in body) values.package = body.package === true;
  if ("platform" in body) values.platform = text(body.platform, 40)?.toLowerCase() ?? null;
  if ("changelog" in body) values.changelog = text(body.changelog, 5000);
  // Child records carry no dates of their own
  const saved = await backend.put<Deliverable>(path, { ...values, date_updated: new Date().toISOString() });
  const products = await productsById(backend, [saved.parent_id]);
  return fileRow(saved, products.get(saved.parent_id ?? ""));
}

// Removes the file from its product. Buyers lose it at once; the object stays in the merchant's bucket.
export async function removeFile({ backend, context }: Admin, id: string) {
  await backend.delete(`${deliverablesPath(context)}/${requireId(id)}`);
}

// Queues "an update is available" emails to everyone with access to the product
export async function emailBuyers({ backend, context }: Admin, productId: string, body: any) {
  await requireProduct(backend, productId);
  await backend.post(appPath(context, "notify-jobs"), {
    product_id: productId,
    message: text(body.message, 2000),
    reset_counts: body.reset_counts === true,
    status: "pending",
    // Due now: the first batch goes out right away
    date_next_batch: new Date().toISOString(),
  });
}

// ----- uploads: the browser sends a file in parts, each relayed to the bucket, so buckets need no CORS setup -----

function requireKey(bucket: Bucket, value: unknown): string {
  const key = requireText(value, "key", 1024);
  // Only this app's folder of the bucket can be written to
  if (key.includes("..") || !key.startsWith(bucket.prefix)) fail("Invalid key");
  return key;
}

export async function startUpload({ backend, req }: Admin, body: any) {
  const bucket = await requireBucket(req);
  const product = await requireProduct(backend, body.product_id);
  const filename = requireText(body.filename, "a file name", 255);
  const key = newObjectKey(bucket, product.id, filename);
  const contentType = typeof body.content_type === "string" && body.content_type ? body.content_type.slice(0, 200) : "application/octet-stream";
  return { key, upload_id: await createMultipartUpload(bucket, key, contentType), part_size: PART_SIZE };
}

export async function relayPart({ req }: Admin, params: URLSearchParams, body: ArrayBuffer) {
  const bucket = await requireBucket(req);
  const key = requireKey(bucket, params.get("key"));
  const uploadId = requireText(params.get("upload_id"), "upload_id", 2000);
  const partNumber = Number(params.get("part_number"));
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) fail("Part numbers must be between 1 and 10000");
  if (body.byteLength === 0 || body.byteLength > PART_SIZE) fail(`Each part must be between 1 byte and ${PART_SIZE} bytes`);
  return { etag: await uploadPart(bucket, key, uploadId, partNumber, body) };
}

export async function finishUpload(admin: Admin, body: any): Promise<SavedFile> {
  const { backend, context, req } = admin;
  const bucket = await requireBucket(req);
  const product = await requireProduct(backend, body.product_id);
  const key = requireKey(bucket, body.key);
  // Keys are made per product, so an upload can't be attached to another product
  if (!key.startsWith(`${bucket.prefix}${product.id}/`)) fail("That upload belongs to another product");
  const parts: { part_number: number; etag: string }[] = Array.isArray(body.parts) ? body.parts : [];
  if (!parts.length || parts.some((p) => !Number.isInteger(p?.part_number) || typeof p?.etag !== "string")) fail("Missing uploaded parts");
  await completeMultipartUpload(bucket, key, requireText(body.upload_id, "upload_id", 2000), parts);

  const filename = requireText(body.filename, "a file name", 255);
  const values = {
    source: "bucket",
    object_key: key,
    filename,
    size: Number.isInteger(body.size) ? body.size : null,
    content_type: text(body.content_type, 200),
    date_updated: new Date().toISOString(),
  };
  const path = deliverablesPath(context);
  const lite = productLite(product);

  // Replacing keeps the file's id, so everyone who already bought it gets the new version
  if (isId(body.replace_id)) {
    const saved = await backend.put<Deliverable>(`${path}/${body.replace_id}`, { ...values, ...("version" in body ? { version: text(body.version, 40) } : {}) });
    if (!saved || saved.parent_id !== product.id) fail("The file to replace belongs to another product");
    return { file: fileRow(saved, lite), now_digital: false };
  }

  const created = await backend.post<Deliverable>(path, {
    parent_id: product.id,
    name: text(body.name, 200) ?? filename,
    ...values,
    sort: await nextSort(backend, context.appId, product.id),
    ...(isId(body.variant_id) ? { variant_id: body.variant_id } : {}),
    ...(text(body.version, 40) ? { version: text(body.version, 40) } : {}),
  });
  return { file: fileRow(created, lite), now_digital: await stopShipping(backend, context.appId, product) };
}

export async function abortUpload({ req }: Admin, body: any) {
  const bucket = await requireBucket(req);
  await abortMultipartUpload(bucket, requireKey(bucket, body.key), requireText(body.upload_id, "upload_id", 2000));
}

// ----- many files at once: which product is each for? -----

const plain = (value: string) =>
  value
    .toLowerCase()
    .replace(/\.[a-z0-9]{1,10}$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Matches file names to products: by SKU, then by the product's address (slug), then by its name. "blue-hour-presets
 * -v2.zip" finds the product whose slug or name the file name starts with. Unmatched files are left for the merchant.
 */
export async function matchFiles({ backend, context }: Admin, filenames: string[]): Promise<FileMatch[]> {
  const names = filenames.slice(0, 200).map((n) => String(n).slice(0, 255));
  const stems = names.map(plain);
  // Every leading part of each name ("blue hour presets v2" → blue-hour-presets-v2, blue-hour-presets, blue-hour,
  // blue), written the ways a SKU or a slug joins words
  const leads = stems.flatMap((stem) => {
    const words = stem.split(" ").filter(Boolean).slice(0, 8);
    return words.flatMap((_, i) => {
      const part = words.slice(0, i + 1);
      return [part.join("-"), part.join("_"), part.join("")];
    });
  });
  const tokens = [...new Set(leads)].slice(0, 400);

  const [bySku, bySlug] = await Promise.all([
    backend.get<{ results: any[] }>("/products", { where: { sku: { $in: [...tokens, ...tokens.map((t) => t.toUpperCase())] } }, limit: 100, fields: PRODUCT_FIELDS }),
    backend.get<{ results: any[] }>("/products", { where: { slug: { $in: tokens } }, limit: 100, fields: PRODUCT_FIELDS }),
  ]);
  const skuOf = new Map((bySku?.results ?? []).map((p) => [plain(String(p.sku ?? "")), p]));
  const slugOf = new Map((bySlug?.results ?? []).map((p) => [plain(String(p.slug ?? "")), p]));

  const found: { product: any | null; by: FileMatch["by"] }[] = [];
  for (const stem of stems) {
    const words = stem.split(" ");
    let product: any = null;
    let by: FileMatch["by"] = null;
    // The longest leading part of the file name that is a SKU or a slug
    for (let n = words.length; n > 0 && !product; n--) {
      const lead = words.slice(0, n).join(" ");
      if (skuOf.has(lead)) [product, by] = [skuOf.get(lead), "sku"];
      else if (slugOf.has(lead)) [product, by] = [slugOf.get(lead), "slug"];
    }
    found.push({ product, by });
  }

  // What's left is searched by name, a few at a time
  const missing = [...new Set(stems.filter((_, i) => !found[i].product))].slice(0, 20);
  const byName = new Map<string, any>();
  await Promise.all(
    missing.map(async (stem) => {
      const page = await backend.get<{ results: any[] }>("/products", { search: stem, limit: 3, fields: PRODUCT_FIELDS }).catch(() => null);
      const hit = (page?.results ?? []).find((p) => {
        const name = plain(String(p.name ?? ""));
        return name && (stem.startsWith(name) || name.startsWith(stem));
      });
      if (hit) byName.set(stem, hit);
    }),
  );
  stems.forEach((stem, i) => {
    if (!found[i].product && byName.has(stem)) found[i] = { product: byName.get(stem), by: "name" };
  });

  // Files these products already have, to offer "replace" for the same file name
  const productIds = [...new Set(found.map((f) => f.product?.id).filter(Boolean))];
  const existing = productIds.length
    ? await backend.get<{ results: Deliverable[] }>(deliverablesPath(context), { where: { parent_id: { $in: productIds }, source: "bucket" }, limit: 1000, fields: "id,name,filename,parent_id" })
    : null;

  return names.map((filename, i) => {
    const { product, by } = found[i];
    const same = product ? (existing?.results ?? []).find((d) => d.parent_id === product.id && d.filename === filename) : null;
    return { filename, product: product ? productOption(product) : null, by, replaces: same ? { id: same.id, name: same.name } : null };
  });
}

// ----- one product: its files, for the file panel and for the product page's own Files field -----

export interface ProductFiles {
  product: ProductOption;
  files: FileRow[];
  storage_ready: boolean;
  // The product gives buyers a license key, so its files may be software packages
  licensed: boolean;
}

export async function productFiles({ backend, context, req }: Admin, id: string): Promise<ProductFiles> {
  const [product, list, ready] = await Promise.all([
    requireProduct(backend, id),
    backend.get<{ results: Deliverable[] }>(deliverablesPath(context), { where: { parent_id: requireId(id, "product") }, limit: 200, sort: "sort asc" }),
    storageReady(req).catch(() => false),
  ]);
  const rows = list?.results ?? [];
  const downloads = await recentDownloads(
    backend,
    context.appId,
    rows.map((d) => d.id),
  );
  const lite = productLite(product);
  return {
    product: productOption(product),
    files: rows.map((d) => fileRow(d, lite, downloads.get(d.id) ?? 0)),
    storage_ready: ready,
    licensed: product.$app?.[context.appId]?.license_enabled === true,
  };
}

// The order buyers see a product's files in: `ids` is every file of the product, first to last
export async function sortFiles({ backend, context }: Admin, productId: string, ids: unknown) {
  if (!Array.isArray(ids) || ids.length > 200 || !ids.every(isId)) fail("Send the files in their new order");
  const list = await backend.get<{ results: Deliverable[] }>(deliverablesPath(context), { where: { parent_id: requireId(productId, "product") }, limit: 200, fields: "id" });
  const own = new Set((list?.results ?? []).map((d) => d.id));
  await Promise.all((ids as string[]).filter((id) => own.has(id)).map((id, index) => backend.put(`${deliverablesPath(context)}/${id}`, { sort: index })));
}
