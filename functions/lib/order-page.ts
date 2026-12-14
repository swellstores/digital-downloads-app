import { isDigital } from "./access";
import { loadCatalog } from "./catalog";
import { deliveryLines, getOrder } from "./grants";
import { buildOrderProducts } from "./library";
import { getSettings } from "./settings";
import { readText } from "./storefront-text";
import type { Order, Page } from "./types";

// How long the thank-you page shows an order's files and keys. Its address is all it takes to open it, so after
// this the buyer uses the emailed link or their account.
const ORDER_PAGE_MS = 24 * 3600_000;
const CHECKOUT_ID = /^[a-f0-9]{32}$/;

/**
 * The order a checkout became. A checkout id is long and random, and Swell's own receipt page opens with nothing
 * else, so it stands for the buyer here too. `cart` says the checkout exists, whether or not it is an order yet.
 */
export async function orderOfCheckout(req: SwellRequest, checkout: unknown): Promise<{ cart: boolean; order: Order | null }> {
  if (typeof checkout !== "string" || !CHECKOUT_ID.test(checkout)) {
    return { cart: false, order: null };
  }

  const carts: Page<{ id: string; order_id?: string | null }> | null = await req.swell.get("/carts", {
    where: { checkout_id: checkout },
    limit: 1,
    fields: "id,order_id",
  });
  const cart = carts?.results?.[0];

  return { cart: Boolean(cart), order: cart?.order_id ? await getOrder(req, cart.order_id) : null };
}

export function orderPageOpen(order: Order): boolean {
  const placed = order.date_created ? new Date(order.date_created).getTime() : NaN;

  return Number.isFinite(placed) && Date.now() - placed < ORDER_PAGE_MS;
}

/**
 * The thank-you page's data (the app page /downloads/order/<checkout id>): the order's files and keys for a day
 * after it was placed, and what to say when there is nothing to show yet, or any more.
 *   ready             its products, as in the account's library
 *   preparing         paid, access still being written (or the order itself): the page checks again by itself
 *   awaiting_payment  nothing is delivered until the payment arrives; the email follows
 *   closed            the day is over: the emailed link or the account
 *   none              nothing digital in this order
 */
export async function orderPage(req: SwellRequest, checkout: unknown, locale?: string) {
  const { cart, order } = await orderOfCheckout(req, checkout);

  if (!cart) {
    return { status: "not_found" };
  }

  if (!order) {
    return { state: "preparing", order: null, products: [], more: false };
  }

  const about = { number: order.number ?? null };

  if (!orderPageOpen(order)) {
    return { state: "closed", order: about, products: [], more: false };
  }

  const settings = await getSettings(req, locale);
  const library = await buildOrderProducts(req, order, settings.delivery, readText(settings.raw, locale));

  if (library.products.length > 0) {
    return { state: "ready", order: about, ...library };
  }

  const catalog = await loadCatalog(
    req,
    deliveryLines(order).map((item) => item.product_id),
  );
  const digital = [...catalog.values()].some((entry) => isDigital(entry.config));

  return { state: !digital ? "none" : order.paid ? "preparing" : "awaiting_payment", order: about, products: [], more: false };
}
