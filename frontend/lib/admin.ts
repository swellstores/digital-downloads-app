import type { SwellBackendAPI, SwellRequestContext, StoreUser } from "@swell/apps-sdk";
import { adminContext, backendOf, fail, functionReq } from "./swell";
import { PAGE_SIZE } from "./types";

// What every /app-api/admin route starts with: a signed-in store user (from the dashboard's pages, or from one of
// the app's own fields on a dashboard page), the app's Backend client, and `req`, which functions/lib takes.
export interface Admin {
  context: SwellRequestContext;
  user: StoreUser;
  backend: SwellBackendAPI;
  req: SwellRequest;
}

export async function adminRoute(request: Request): Promise<Admin> {
  const { context, user } = await adminContext(request);
  return { context, user, backend: backendOf(context), req: functionReq(context, request) };
}

const ID = /^[a-f0-9]{24}$/i;
export const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export function requireId(value: unknown, name = "id"): string {
  if (!isId(value)) fail(`Invalid ${name}`);
  return value as string;
}

export function requireText(value: unknown, name: string, max = 200): string {
  if (typeof value !== "string" || !value.trim()) fail(`Enter ${name}`);
  return (value as string).trim().slice(0, max);
}

// A page of the store's dashboard, e.g. dashUrl(context, "products/<id>"). Opens in a new tab from the app's frame.
export function dashUrl(context: Pick<SwellRequestContext, "adminUrl" | "environmentId">, path: string) {
  const base = context.adminUrl.replace(/\/admin\/?$/, "").replace(/\/$/, "");
  return `${base}/admin${context.environmentId === "test" ? "/test" : ""}/${path.replace(/^\//, "")}`;
}

// What lists show of a product
export interface ProductLite {
  id: string;
  name: string;
  slug: string | null;
  sku: string | null;
  image: string | null;
  // The product ships: buyers are asked for an address at checkout
  ships: boolean;
  variants: { id: string; name: string; sku: string | null }[];
}

export const PRODUCT_FIELDS = "id,name,slug,sku,images,type,delivery,shipment_weight,variants,$app";

export function productLite(product: any): ProductLite {
  const variants = Array.isArray(product?.variants) ? product.variants : (product?.variants?.results ?? []);
  return {
    id: product.id,
    name: product.name ?? "Untitled product",
    slug: product.slug ?? null,
    sku: product.sku ?? null,
    image: product.images?.[0]?.file?.url ?? null,
    ships: product.delivery === "shipment",
    variants: variants.map((v: any) => ({ id: v.id, name: v.name ?? "Variant", sku: v.sku ?? null })),
  };
}

export async function productsById(backend: SwellBackendAPI, ids: (string | null | undefined)[]): Promise<Map<string, ProductLite>> {
  const unique = [...new Set(ids.filter(isId))];
  const map = new Map<string, ProductLite>();
  if (!unique.length) return map;
  const page = await backend.get<{ results: any[] }>("/products", { where: { id: { $in: unique } }, limit: unique.length, fields: PRODUCT_FIELDS });
  for (const product of page?.results ?? []) map.set(product.id, productLite(product));
  return map;
}

// One page of a list. When the page asked for is past the last one by now (its only row was revoked or removed), the
// last one instead.
export async function listPage<T>(backend: SwellBackendAPI, path: string, query: Record<string, unknown> & { page: number }) {
  const read = (page: number) => backend.get<{ count?: number; results: T[] }>(path, { ...query, page, limit: PAGE_SIZE });
  let { page } = query;
  let list = await read(page);
  const pages = Math.max(Math.ceil((list?.count ?? 0) / PAGE_SIZE), 1);
  if (page > pages) list = await read((page = pages));
  const results = list?.results ?? [];
  return { results, count: list?.count ?? results.length, page, pages };
}

export function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
