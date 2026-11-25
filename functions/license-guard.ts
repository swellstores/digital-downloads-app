import { countAvailable, findRenewableKey } from "./lib/licenses";
import type { OrderItem, Page, Product } from "./lib/types";

export const config: SwellConfig = {
  description: "Stop an order when a product's imported license keys can't cover it",
  timeout: 5000,
  model: {
    events: ["before:order.created"],
  },
};

/**
 * Runs inside order creation, so it does the least it can: one product query,
 * and key counts only for products that sell from a key pool. Hook errors fail
 * open, so a failure here never blocks checkout; grant-access then emails
 * admins about any order left without keys.
 */
export default async function (req: SwellRequest) {
  const items: OrderItem[] = req.data.items ?? [];

  // Renewals keep the subscription's existing key
  if (items.length === 0 || req.data.subscription_id) {
    return;
  }

  const productIds = [...new Set(items.map((item) => item.product_id).filter(Boolean))];

  const pooled: Page<Product> | null = await req.swell.get("/products", {
    where: {
      id: { $in: productIds },
      [`$app.${req.appId}.license_enabled`]: true,
      [`$app.${req.appId}.license_source`]: "pool",
    },
    fields: `id,name,$app.${req.appId}.license_renewal`,
    limit: productIds.length,
  });

  for (const product of pooled?.results ?? []) {
    const needed = new Map<string, number>();

    for (const item of items) {
      if (item.product_id === product.id) {
        const variant = item.variant_id ?? "";
        needed.set(variant, (needed.get(variant) ?? 0) + (item.quantity ?? 1));
      }
    }

    // A customer renewing keeps their key, so one unit needs no new one
    if ((product as any).$app?.[req.appId!]?.license_renewal === "extend" && req.data.account_id) {
      for (const [variantId, quantity] of needed) {
        if (quantity > 0 && (await findRenewableKey(req, req.data.account_id, product.id, variantId || null))) {
          needed.set(variantId, quantity - 1);
        }
      }
    }

    // Keys for one variant serve only it; keys for any variant are shared, so
    // they're counted once for the whole cart, not once per variant
    const shared = await countAvailable(req, product.id, null);
    let sharedNeeded = 0;

    for (const [variantId, quantity] of needed) {
      const own = variantId ? (await countAvailable(req, product.id, variantId)) - shared : 0;
      sharedNeeded += Math.max(quantity - own, 0);
    }

    if (sharedNeeded > shared) {
      const total = [...needed.values()].reduce((sum, quantity) => sum + quantity, 0);
      const available = total - (sharedNeeded - shared);

      throw req.reject(
        "license_keys_sold_out",
        available > 0 ? `Only ${available} of ${product.name} left.` : `${product.name} is sold out.`,
        { status: 409 },
      );
    }
  }
}
