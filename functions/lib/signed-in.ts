import type { Order, Page } from "./types";

type OrderFlags = Pick<Order, "id"> & { guest?: boolean; migrated?: boolean };
type CartFlags = { order_id?: string; account_logged_in?: boolean };
type Reader = { get(path: string, query?: Record<string, unknown>): Promise<unknown> };

/** What signedInFrom needs of the orders' carts. */
export const CART_FIELDS = "order_id,account_logged_in";

/**
 * Which of these orders were placed while signed in to their account: the only orders whose files and keys show
 * in that account. Swell lets anyone set a password on a guest account by its email, so an order placed as a guest
 * must never show there.
 *
 * Swell's own `guest` flag isn't enough. A new order whose account has a password gets `account_logged_in: false`
 * (schema-api-server features/orders/accounts.js, on create), so it is marked `guest` even when the shopper checked
 * out signed in; the cart it came from keeps `account_logged_in: true`. So an order Swell marks `guest` still counts
 * when its own cart was signed in. That cart flag is set only by signing in or by checking out with a password: the
 * second can be someone claiming a guest account, but then it marks only the order they place themselves, never
 * the earlier guest orders. Orders brought over from another platform never count.
 */
export function signedInFrom(orders: OrderFlags[], carts: CartFlags[]): Set<string> {
  const signedIn = new Set(orders.filter((order) => !order.guest && !order.migrated).map((order) => order.id));
  const unsure = new Set(orders.filter((order) => order.guest && !order.migrated).map((order) => order.id));

  for (const cart of carts) {
    if (cart.account_logged_in === true && cart.order_id && unsure.has(cart.order_id)) {
      signedIn.add(cart.order_id);
    }
  }

  return signedIn;
}

/** The carts of these orders, as signedInFrom reads them. */
export async function cartsOf(client: Reader, orderIds: string[]): Promise<CartFlags[]> {
  if (orderIds.length === 0) return [];
  const page = (await client.get("/carts", { where: { order_id: { $in: orderIds } }, fields: CART_FIELDS, limit: orderIds.length })) as Page<CartFlags> | null;
  return page?.results ?? [];
}

/** signedInFrom, reading the carts only of the orders Swell marks `guest`. */
export async function signedInOrders(req: SwellRequest, orders: OrderFlags[]): Promise<Set<string>> {
  const unsure = orders.filter((order) => order.guest && !order.migrated).map((order) => order.id);
  return signedInFrom(orders, await cartsOf(req.swell, unsure));
}
