import { deliverablesPath } from "../../functions/lib/catalog";
import type { Admin } from "./admin";
import { storageReady } from "./files";
import { appPath } from "./swell";

// The Overview page's numbers, in six reads sent together.

const DAY = 86_400_000;

export interface Overview {
  setup: { storage: boolean; files: boolean; orders: boolean; receipt: boolean };
  stats: { downloads: number; buyers: number; products: number; files: number };
  // Orders still owed license keys because a product's imported keys ran out
  owedKeys: number;
  top: { id: string; name: string; downloads: number }[];
  recent: { id: string; file: string; order_id: string; order: string | null; date: string | null; place: string | null; retry: boolean }[];
}

export async function overview({ backend, context, req }: Pick<Admin, "backend" | "context" | "req">): Promise<Overview> {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [storage, files, buyers, events, owed, checkout] = await Promise.all([
    storageReady(req).catch(() => false),
    backend.get<{ count: number; results: { parent_id: string }[] }>(deliverablesPath(context), { limit: 1000, fields: "parent_id" }),
    backend.get<{ count: number }>(appPath(context, "grants"), { where: { status: "active" }, limit: 1, fields: "id" }),
    backend.get<{ count: number; results: any[] }>(appPath(context, "download-events"), {
      where: { date_created: { $gt: since } },
      sort: "date_created desc",
      limit: 1000,
      fields: "deliverable_id,deliverable_name,order_id,date_created,place,retry",
    }),
    backend
      .get<{ count: number }>("/orders", { where: { [`$app.${context.appId}.keys_missing`]: { $gt: 0 } }, limit: 1, fields: "id" })
      .catch(() => ({ count: 0 })),
    backend
      .get<{ custom_receipt_enabled?: boolean; custom_receipt_url?: string }>("/settings/checkout")
      .catch(() => null),
  ]);

  const counted = (events?.results ?? []).filter((e) => !e.retry);
  const tally = new Map<string, { id: string; name: string; downloads: number }>();
  for (const event of counted) {
    const row = tally.get(event.deliverable_id) ?? { id: event.deliverable_id, name: event.deliverable_name ?? "A file", downloads: 0 };
    row.downloads++;
    tally.set(event.deliverable_id, row);
  }

  const recent = (events?.results ?? []).slice(0, 8);
  const orderIds = [...new Set(recent.map((e) => e.order_id).filter(Boolean))];
  const orders = orderIds.length
    ? await backend.get<{ results: { id: string; number?: string }[] }>("/orders", { where: { id: { $in: orderIds } }, limit: orderIds.length, fields: "id,number" }).catch(() => null)
    : null;
  const numbers = new Map((orders?.results ?? []).map((o) => [o.id, o.number ?? null]));

  return {
    setup: {
      storage,
      files: (files?.count ?? 0) > 0,
      orders: (buyers?.count ?? 0) > 0 || (events?.count ?? 0) > 0,
      receipt: receiptSet(checkout),
    },
    stats: {
      // Retries within 30 minutes aren't downloads; past 1,000 events the log's own count stands in
      downloads: (events?.count ?? 0) > 1000 ? (events?.count ?? 0) : counted.length,
      buyers: buyers?.count ?? 0,
      products: new Set((files?.results ?? []).map((f) => f.parent_id)).size,
      files: files?.count ?? 0,
    },
    owedKeys: owed?.count ?? 0,
    top: [...tally.values()].sort((a, b) => b.downloads - a.downloads).slice(0, 5),
    recent: recent.map((e) => ({
      id: e.id,
      file: e.deliverable_name ?? "A file",
      order_id: e.order_id,
      order: numbers.get(e.order_id) ?? null,
      date: e.date_created ?? null,
      place: e.place ?? null,
      retry: Boolean(e.retry),
    })),
  };
}

// The thank-you page's address after the storefront's, with the checkout id Swell's checkout fills in
export const RECEIPT_PATH = "/downloads/order/{checkout_id}";

/** Checkout sends buyers to the app's thank-you page (Checkout settings › Receipt page). */
export function receiptSet(checkout: { custom_receipt_enabled?: boolean; custom_receipt_url?: string } | null): boolean {
  return Boolean(checkout?.custom_receipt_enabled && checkout.custom_receipt_url?.includes(RECEIPT_PATH));
}
