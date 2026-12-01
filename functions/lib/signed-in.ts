import type { Order, Page } from "./types";

type OrderFlags = Pick<Order, "id"> & { guest?: boolean; migrated?: boolean };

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
export async function signedInOrders(req: SwellRequest, orders: OrderFlags[]): Promise<Set<string>> {
  const signedIn = new Set(orders.filter((order) => !order.guest && !order.migrated).map((order) => order.id));
  const unsure = orders.filter((order) => order.guest && !order.migrated).map((order) => order.id);

  if (unsure.length > 0) {
    const carts: Page<{ order_id?: string; account_logged_in?: boolean }> | null = await req.swell.get("/carts", {
      where: { order_id: { $in: unsure } },
      fields: "order_id,account_logged_in",
      limit: unsure.length,
    });

    for (const cart of carts?.results ?? []) {
      if (cart.account_logged_in === true && cart.order_id && unsure.includes(cart.order_id)) {
        signedIn.add(cart.order_id);
      }
    }
  }

  return signedIn;
}
