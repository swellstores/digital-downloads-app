import { describeGrants, listGrants, type ItemView } from "../../functions/lib/grants";
import type { Order, Page } from "../../functions/lib/types";
import { dashUrl, requireId, type Admin } from "./admin";
import { fail } from "./swell";

// What the dashboard's own order and customer pages show of digital purchases. Read-only, and built from the same
// views as the buyer's downloads page (describeGrants), so the merchant and the buyer never see different answers.
// Access is changed on the app's Buyers page, which both link to.

export interface FileSummary {
  id: string;
  name: string;
  kind: "file" | "link";
  version: string | null;
  downloads_used: number;
  // null: unlimited
  downloads_left: number | null;
  date_last_download: string | null;
}

export interface KeySummary {
  key: string;
  status: string;
  devices_used: number;
  // null: unlimited
  device_limit: number | null;
}

// One digital order item: who can open what, and until when
export interface AccessSummary {
  id: string;
  product: string;
  variant: string | null;
  order_id: string;
  order_number: string | null;
  // active, or why it can't be used: suspended, ended, expired, revoked, canceled, refunded
  status: string;
  date_expires: string | null;
  // The last download of any of its files. Purchases from before the app kept a date per file have only this
  date_last_download: string | null;
  // When the buyer agreed to immediate access (EU, EEA and UK orders, with the delivery setting on)
  date_consent: string | null;
  files: FileSummary[];
  keys: KeySummary[];
}

export interface OrderSummary {
  items: AccessSummary[];
  manage_url: string;
}

export interface CustomerSummary {
  items: AccessSummary[];
  // The customer has more than the newest CUSTOMER_LIMIT; the rest is on the Buyers page
  more: boolean;
  manage_url: string;
}

type Reader = Pick<Admin, "backend" | "context" | "req">;

export const CUSTOMER_LIMIT = 50;

// What access checks and names read of an order
const ORDER_FIELDS = "id,number,canceled,refunded,items";

// The app's Buyers page in the dashboard, searched by an order's number or a buyer's email address. Without one it
// opens unfiltered: a search that can match nothing would show an empty page.
function manageUrl(context: Admin["context"], search?: string | null) {
  return dashUrl(context, `app/${context.appId}/buyers${search ? `?search=${encodeURIComponent(search)}` : ""}`);
}

function summarize(item: ItemView, order?: Order): AccessSummary {
  const { grant } = item;
  return {
    id: grant.id,
    product: item.product_name,
    variant: item.variant_name,
    order_id: grant.order_id,
    order_number: order?.number ?? null,
    status: item.denial ?? "active",
    date_expires: grant.date_expires ?? null,
    date_last_download: grant.date_last_download ?? null,
    date_consent: grant.date_consent ?? null,
    files: item.deliverables.map((file) => ({
      id: file.id,
      name: file.name,
      kind: file.source === "bucket" ? "file" : "link",
      version: file.version,
      downloads_used: grant.download_counts?.[file.id] ?? 0,
      downloads_left: file.downloads_left,
      date_last_download: grant.last_downloads?.[file.id] ?? null,
    })),
    keys: item.license_keys.map((key) => ({
      key: key.key,
      status: key.status,
      devices_used: key.activations_used,
      device_limit: key.activation_limit,
    })),
  };
}

export async function orderSummary({ backend, context, req }: Reader, id: string): Promise<OrderSummary> {
  const [order, grants] = await Promise.all([
    backend.get<Order | null>(`/orders/${requireId(id, "order")}`, { fields: ORDER_FIELDS }),
    listGrants(req, { order_id: id }),
  ]);
  if (!order) return fail("That order no longer exists", 404);
  const items = await describeGrants(req, grants, new Map([[order.id, order]]));
  return { items: items.map((item) => summarize(item, order)), manage_url: manageUrl(context, order.number) };
}

// Everything the customer was given access to, newest first
export async function customerSummary({ backend, context, req }: Reader, id: string): Promise<CustomerSummary> {
  const [account, found] = await Promise.all([
    backend.get<{ id: string; email?: string | null } | null>(`/accounts/${requireId(id, "customer")}`, { fields: "id,email" }),
    // One more than shown, to know whether there are more
    listGrants(req, { account_id: id }, CUSTOMER_LIMIT + 1, "date_created desc"),
  ]);
  if (!account) return fail("That customer no longer exists", 404);
  const grants = found.slice(0, CUSTOMER_LIMIT);
  const orderIds = [...new Set(grants.map((grant) => grant.order_id))];
  const page = orderIds.length ? await backend.get<Page<Order> | null>("/orders", { where: { id: { $in: orderIds } }, limit: orderIds.length, fields: ORDER_FIELDS }) : null;
  const orders = new Map((page?.results ?? []).map((order) => [order.id, order]));
  const items = await describeGrants(req, grants, orders);
  return {
    items: items.map((item) => summarize(item, orders.get(item.grant.order_id))),
    more: found.length > CUSTOMER_LIMIT,
    manage_url: manageUrl(context, account.email),
  };
}
