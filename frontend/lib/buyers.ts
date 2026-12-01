import type { SwellBackendAPI } from "@swell/apps-sdk";
import { deliverablesForVariant, downloadsLeft, grantDenial } from "../../functions/lib/access";
import { deliverablesPath, loadCatalog } from "../../functions/lib/catalog";
import { deliveryLines, describeGrants, getOrder, grantOrder, grantsPath, listGrants, orderAccess, setOrderGrantsStatus, writeOrderAccess } from "../../functions/lib/grants";
import { listKeys, normalizeInstance, removeActivation } from "../../functions/lib/licenses";
import { cartsOf, signedInFrom, signedInOrders } from "../../functions/lib/signed-in";
import { randomToken } from "../../functions/lib/tokens";
import type { Deliverable, Grant, GrantStatus, Order, Page } from "../../functions/lib/types";
import { isId, requireId, type Admin } from "./admin";
import { BUYER_STATUSES, type BuyerDetail, type BuyerList, type BuyerRow, type BuyerStatus, type DownloadList } from "./buyer-types";
import { appPath, fail } from "./swell";
import { PAGE_SIZE } from "./types";

// Buyers: one row per purchase (a "grant" in the data: the access one digital order item gave), and the download log.
// The panel's actions are the order page's own (functions/order-actions.ts) and, like them, apply to the whole order.

const DAY = 86_400_000;

type BuyerOrder = Order & { guest?: boolean; migrated?: boolean; billing?: { name?: string | null } | null };
interface Account {
  id: string;
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
}

const ORDER_FIELDS = "id,number,account_id,guest,migrated,canceled,refunded,billing,items";
const ACCOUNT_FIELDS = "id,name,first_name,last_name,email";

// How each filter is stored on a grant; "all" has none
const STORED: Record<BuyerStatus, GrantStatus | undefined> = { active: "active", paused: "suspended", revoked: "revoked", all: undefined };

export interface BuyerQuery {
  status: BuyerStatus;
  search?: string;
  product?: string;
  page: number;
}

export function buyerQueryFrom(params: URLSearchParams): BuyerQuery {
  const status = params.get("status") as BuyerStatus;
  return {
    status: BUYER_STATUSES.includes(status) ? status : "active",
    search: params.get("search")?.trim().slice(0, 100) || undefined,
    product: isId(params.get("product")) ? params.get("product")! : undefined,
    page: Math.max(Number(params.get("page")) || 1, 1),
  };
}

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter(isId))];

async function idsWhere(backend: SwellBackendAPI, path: string, where: Record<string, unknown>): Promise<string[]> {
  const page = await backend.get<Page<{ id: string }>>(path, { where, limit: PAGE_SIZE, fields: "id" });
  return (page?.results ?? []).map((record) => record.id);
}

// "#1041" and "1041" are the same order
const ordersNumbered = (backend: SwellBackendAPI, search: string) => idsWhere(backend, "/orders", { number: search.replace(/^#\s*/, "") });

/**
 * What a search adds to the grants query: the buyer with that email address, or the order with that number. Empty
 * without a search; null when the search names no one, so there is nothing to list.
 */
export async function searchFilter(backend: SwellBackendAPI, search?: string): Promise<Record<string, unknown> | null> {
  if (!search) return {};
  const byEmail = search.includes("@");
  // Swell keeps email addresses in lower case
  const ids = await (byEmail ? idsWhere(backend, "/accounts", { email: search.toLowerCase() }) : ordersNumbered(backend, search));
  return ids.length ? { [byEmail ? "account_id" : "order_id"]: { $in: ids } } : null;
}

/** How access reads: why it is off, "limit" when every file's downloads are used up, else "active". */
export function accessStatus(grant: Grant, order: Pick<Order, "canceled" | "refunded">, files: Deliverable[], now = new Date()): string {
  const denial = grantDenial(grant, order, now);
  if (denial) return denial;
  const own = deliverablesForVariant(files, grant.variant_id);
  return own.length > 0 && own.every((file) => downloadsLeft(grant, file.id) === 0) ? "limit" : "active";
}

export function downloadsUsed(grant: Grant): number {
  return Object.values(grant.download_counts ?? {}).reduce((sum, count) => sum + (Number(count) || 0), 0);
}

/** A purchase as the list shows it. `files` are its product's files, which decide "Downloads used up". */
// signedIn: the order was placed while signed in to its account (functions/lib/signed-in.ts), else it reads as a guest
export function buyerRow(grant: Grant, order: BuyerOrder | undefined, account: Account | null | undefined, files: Deliverable[], signedIn: boolean, now = new Date()): BuyerRow {
  // A product inside a bundle is its own line
  const item = order ? deliveryLines(order).find((line) => line.id === grant.item_id) : undefined;
  return {
    id: grant.id,
    order_id: grant.order_id,
    order_number: order?.number ?? null,
    name: account?.name || [account?.first_name, account?.last_name].filter(Boolean).join(" ") || order?.billing?.name || null,
    email: account?.email ?? null,
    guest: !signedIn,
    product: item?.product_name ?? "Product",
    variant: item?.variant?.name ?? null,
    status: accessStatus(grant, order ?? {}, files, now),
    downloads: downloadsUsed(grant),
    expires: grant.date_expires ?? null,
    subscription: Boolean(grant.subscription_id),
    last_download: grant.date_last_download ?? null,
  };
}

const NOTHING: BuyerList = { buyers: [], count: 0, page: 1, pages: 1, counts: { active: 0, paused: 0, revoked: 0, all: 0 } };

export async function listBuyers({ backend, context }: Pick<Admin, "backend" | "context">, query: BuyerQuery, now = new Date()): Promise<BuyerList> {
  const found = await searchFilter(backend, query.search);
  if (!found) return NOTHING;
  const path = grantsPath(context);
  const base = { ...found, ...(query.product ? { product_id: query.product } : {}) };
  const stored = STORED[query.status];
  const count = (status: GrantStatus) => backend.get<Page<Grant>>(path, { where: { ...base, status }, limit: 1, fields: "id" }).then((page) => page?.count ?? 0);

  // Three reads give all four counts: the list's own, and two statuses counted on their own. The last is what's left.
  const [first, second] = (["active", "suspended", "revoked"] as const).filter((status) => status !== stored);
  const [list, firstCount, secondCount] = await Promise.all([
    backend.get<Page<Grant>>(path, { where: stored ? { ...base, status: stored } : base, limit: PAGE_SIZE, page: query.page, sort: "date_created desc" }),
    count(first),
    count(second),
  ]);
  const grants = list?.results ?? [];
  const total = list?.count ?? grants.length;
  const all = stored ? total + firstCount + secondCount : total;
  const by = { [first]: firstCount, [second]: secondCount, [stored ?? "revoked"]: stored ? total : Math.max(all - firstCount - secondCount, 0) } as Record<GrantStatus, number>;

  // Only access with a download limit can be used up, so only those products' files are read
  const limited = unique(grants.filter((grant) => grant.download_limit).map((grant) => grant.product_id));
  const orderIds = unique(grants.map((grant) => grant.order_id));
  const accountIds = unique(grants.map((grant) => grant.account_id));
  // The orders' carts are read alongside them: they say whether a guest-marked order was placed signed in
  const [orders, carts, accounts, files] = await Promise.all([
    orderIds.length ? backend.get<Page<BuyerOrder>>("/orders", { where: { id: { $in: orderIds } }, limit: orderIds.length, fields: ORDER_FIELDS }) : null,
    cartsOf(backend, orderIds).catch(() => []),
    // Without the buyers' names the list is still worth showing
    accountIds.length ? backend.get<Page<Account>>("/accounts", { where: { id: { $in: accountIds } }, limit: accountIds.length, fields: ACCOUNT_FIELDS }).catch(() => null) : null,
    limited.length ? backend.get<Page<Deliverable>>(deliverablesPath(context), { where: { parent_id: { $in: limited } }, limit: 1000, fields: "id,parent_id,variant_id" }) : null,
  ]);
  const orderOf = new Map((orders?.results ?? []).map((order) => [order.id, order]));
  const accountOf = new Map<string, Account>((accounts?.results ?? []).map((account) => [account.id, account]));
  const filesOf = (productId: string) => (files?.results ?? []).filter((file) => file.parent_id === productId);
  const signedIn = signedInFrom(orders?.results ?? [], carts);

  return {
    buyers: grants.map((grant) => buyerRow(grant, orderOf.get(grant.order_id), accountOf.get(grant.account_id ?? ""), grant.download_limit ? filesOf(grant.product_id) : [], signedIn.has(grant.order_id), now)),
    count: total,
    page: query.page,
    pages: Math.max(Math.ceil(total / PAGE_SIZE), 1),
    counts: { active: by.active, paused: by.suspended, revoked: by.revoked, all },
  };
}

/** Every download, newest first. The search is an order number. */
export async function listDownloads({ backend, context }: Pick<Admin, "backend" | "context">, query: Pick<BuyerQuery, "search" | "page">): Promise<DownloadList> {
  const searched = query.search ? await ordersNumbered(backend, query.search) : null;
  if (searched && !searched.length) return { downloads: [], count: 0, page: 1, pages: 1 };
  const list = await backend.get<Page<any>>(appPath(context, "download-events"), {
    ...(searched ? { where: { order_id: { $in: searched } } } : {}),
    sort: "date_created desc",
    limit: PAGE_SIZE,
    page: query.page,
    fields: "id,deliverable_name,order_id,date_created,place,retry",
  });
  const events = list?.results ?? [];
  const orderIds = unique(events.map((event) => event.order_id));
  const orders = orderIds.length ? await backend.get<Page<Order>>("/orders", { where: { id: { $in: orderIds } }, limit: orderIds.length, fields: "id,number" }).catch(() => null) : null;
  const numberOf = new Map<string, string | null>((orders?.results ?? []).map((order) => [order.id, order.number ?? null]));
  const total = list?.count ?? events.length;
  return {
    downloads: events.map((event) => ({
      id: event.id,
      date: event.date_created ?? null,
      file: event.deliverable_name ?? "A file",
      order_id: event.order_id,
      order_number: numberOf.get(event.order_id) ?? null,
      place: event.place ?? null,
      retry: Boolean(event.retry),
    })),
    count: total,
    page: query.page,
    pages: Math.max(Math.ceil(total / PAGE_SIZE), 1),
  };
}

// ----- one purchase: the panel, and its actions -----

type One = Pick<Admin, "backend" | "req">;

async function purchase({ req }: One, id: string): Promise<{ grant: Grant; order: BuyerOrder }> {
  const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${requireId(id)}`);
  if (!grant) return fail("That purchase no longer exists", 404);
  const order: BuyerOrder | null = await getOrder(req, grant.order_id);
  if (!order) return fail("That purchase's order no longer exists", 404);
  return { grant, order };
}

async function describe({ backend, req }: One, grant: Grant, order: BuyerOrder, now = new Date()): Promise<BuyerDetail> {
  const [account, catalog, signedIn] = await Promise.all([
    isId(grant.account_id) ? backend.get<Account>(`/accounts/${grant.account_id}`, { fields: ACCOUNT_FIELDS }).catch(() => null) : null,
    loadCatalog(req, [grant.product_id]),
    signedInOrders(req, [order]).catch(() => new Set<string>()),
  ]);
  const [view] = await describeGrants(req, [grant], new Map([[order.id, order]]), catalog);
  return {
    row: { ...buyerRow(grant, order, account, catalog.get(grant.product_id)?.config.deliverables ?? [], signedIn.has(order.id), now), product: view.product_name, variant: view.variant_name },
    files: view.deliverables.map((file) => ({ id: file.id, name: file.name, used: grant.download_counts?.[file.id] ?? 0, left: file.downloads_left })),
    keys: view.license_keys.map((key) => ({
      key: key.key,
      status: key.status === "revoked" ? "revoked" : key.date_expires && new Date(key.date_expires) <= now ? "expired" : "active",
      tier: key.tier,
      expires: key.date_expires,
      limit: key.activation_limit,
      devices: key.devices.map((device) => ({ id: device.instance_id, name: device.name })),
    })),
    notified: orderAccess(req, order).date_notified ?? null,
  };
}

export async function buyerDetail(admin: One, id: string): Promise<BuyerDetail> {
  const { grant, order } = await purchase(admin, id);
  return describe(admin, grant, order);
}

/**
 * One action on a purchase, answered with what to tell the merchant and the purchase as it is now. Each does what
 * the same action in the order's Actions menu does.
 */
export async function buyerAction(admin: One, id: string, body: Record<string, any>): Promise<{ message: string; buyer: BuyerDetail }> {
  const before = await purchase(admin, id);
  const message = await act(admin.req, before.grant, before.order, body);
  const { grant, order } = await purchase(admin, id);
  return { message, buyer: await describe(admin, grant, order) };
}

async function act(req: SwellRequest, grant: Grant, order: BuyerOrder, body: Record<string, any>): Promise<string> {
  const update = (grantId: string, values: Record<string, unknown>) => req.swell.put(`${grantsPath(req)}/${grantId}`, values);

  switch (body.action) {
    case "resend_email": {
      if (!order.paid && !(order.grand_total === 0 && !order.draft)) fail("This order isn't paid yet");
      // Creates anything missing first, e.g. keys owed after a pool ran out
      const result = await grantOrder(req, order, { notify: "always" });
      if (!result) return "This order has no digital items.";
      if (!result.notified) fail("This order's access is revoked. Restore it first");
      return result.keysMissing
        ? `Downloads email sent, but ${result.keysMissing} license ${result.keysMissing === 1 ? "key is" : "keys are"} still missing. Import more keys, then resend.`
        : "Downloads email sent.";
    }

    case "reset_counts": {
      const grants = await listGrants(req, { order_id: order.id });
      await Promise.all(grants.map((each) => update(each.id, { $set: { download_counts: {} } })));
      return "Download counts reset.";
    }

    // One file of this purchase
    case "reset_file": {
      await update(grant.id, { $set: { [`download_counts.${requireId(body.file_id, "file")}`]: 0 } });
      return "Download count reset.";
    }

    case "extend_access": {
      const days = Number(body.days);
      if (!Number.isInteger(days) || days < 1 || days > 3650) fail("Enter a number of days between 1 and 3650");
      const now = Date.now();
      const grants = (await listGrants(req, { order_id: order.id })).filter((each) => each.date_expires);
      // Expired access restarts from today rather than from the old date
      await Promise.all(grants.map((each) => update(each.id, { date_expires: new Date(Math.max(now, new Date(each.date_expires!).getTime()) + days * DAY).toISOString() })));
      return grants.length ? `Access extended by ${days} ${days === 1 ? "day" : "days"}.` : "This order's downloads don't expire.";
    }

    case "revoke_access": {
      await setOrderGrantsStatus(req, order.id, ["active", "suspended"], "revoked", "admin");
      await req.swell.put(`/orders/${order.id}`, req.appValues({ access_status: "revoked" }));
      return "Access and license keys revoked.";
    }

    case "restore_access": {
      const grants = await setOrderGrantsStatus(req, order.id, ["revoked"], "active", null);
      if (grants.length === 0) return "Nothing to restore.";
      await req.swell.put(`/orders/${order.id}`, req.appValues({ access_status: "granted" }));
      return order.canceled || order.refunded
        ? "Access restored, but buyers still can't download because the order is canceled or refunded."
        : "Access and license keys restored.";
    }

    // A new downloads link for the order. The downloads page checks the token its grants hold, so the link in the
    // emails already sent stops working with this write.
    case "replace_link": {
      const grants = await listGrants(req, { order_id: order.id });
      const token = randomToken();
      await Promise.all(grants.map((each) => update(each.id, { access_token: token })));
      // As with the downloads email, nothing is sent while access is revoked
      const email = body.email === true && grants.some((each) => each.status !== "revoked");
      const catalog = email ? await loadCatalog(req, grants.map((each) => each.product_id)) : undefined;
      await writeOrderAccess(req, order, token, {}, undefined, catalog ? { grants, catalog } : undefined);
      return email ? "New downloads link emailed to the buyer. The old link no longer works." : "New downloads link made. The old link no longer works.";
    }

    case "remove_device": {
      const license = (await listKeys(req, { grant_id: grant.id }, 1000)).find((key) => key.key === body.key);
      if (!license) return fail("That license key isn't part of this purchase", 404);
      await removeActivation(req, license, normalizeInstance(String(body.device ?? "")));
      return "Device removed.";
    }

    default:
      return fail("Unknown action");
  }
}
