import type { DeliverySettings } from "./settings";
import type { Deliverable, DigitalConfig, Grant, Order, OrderItem, Product } from "./types";

export type Denial =
  | "revoked"
  | "suspended"
  | "ended"
  | "canceled"
  | "refunded"
  | "expired"
  | "limit";

export const DENIAL_MESSAGES: Record<Denial, string> = {
  revoked: "Access to this purchase has been removed.",
  suspended: "Downloads are paused while your subscription isn't active.",
  ended: "Your subscription has ended, so its downloads are no longer available.",
  canceled: "This order was canceled.",
  refunded: "This order was refunded.",
  expired: "Your download period has ended.",
  limit: "You've used all the downloads for this item.",
};

const DAY_MS = 86_400_000;

/** A child collection can come back as a plain array or as a page of results. */
export function toArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (value && typeof value === "object" && Array.isArray((value as any).results)) {
    return (value as any).results;
  }

  return [];
}

export function digitalConfig(
  product: Product,
  appId: string,
  deliverables?: Deliverable[],
): DigitalConfig {
  const values = product.$app?.[appId] ?? {};

  return {
    ...values,
    deliverables: deliverables ?? toArray<Deliverable>(values.deliverables),
  };
}

export function isDigital(config: DigitalConfig): boolean {
  return config.deliverables.length > 0 || config.license_enabled === true;
}

export function isSubscriptionProduct(product: Product & { delivery?: string }): boolean {
  return product.type === "subscription" || product.delivery === "subscription";
}

/**
 * Whether an order line is part of a subscription: the older subscription product type, a standard product sold
 * with its subscription purchase option, or any line of a renewal order (which points at its subscription).
 */
export function isSubscriptionItem(
  product: Product & { delivery?: string },
  item: Pick<OrderItem, "purchase_option">,
  order: Pick<Order, "subscription_id">,
): boolean {
  return isSubscriptionProduct(product) || item.purchase_option?.type === "subscription" || Boolean(order.subscription_id);
}

/** Deliverables without a variant apply to every variant. */
export function deliverablesForVariant(
  deliverables: Deliverable[],
  variantId?: string | null,
): Deliverable[] {
  return deliverables.filter(
    (deliverable) => !deliverable.variant_id || deliverable.variant_id === variantId,
  );
}

export function addDays(from: Date, days?: number | null): string | null {
  return days ? new Date(from.getTime() + days * DAY_MS).toISOString() : null;
}

/** Why a grant can't be used right now, or null when it can. */
export function grantDenial(
  grant: Grant,
  order: Pick<Order, "canceled" | "refunded">,
  now = new Date(),
): Denial | null {
  if (grant.status === "revoked") {
    return "revoked";
  }

  if (grant.status === "suspended") {
    // A canceled subscription has ended; a paused one can come back
    return grant.reason === "subscription_canceled" ? "ended" : "suspended";
  }

  if (order.canceled) {
    return "canceled";
  }

  if (order.refunded) {
    return "refunded";
  }

  if (grant.date_expires && new Date(grant.date_expires) <= now) {
    return "expired";
  }

  return null;
}

// Buyers in these countries may cancel a distance purchase within 14 days, unless they agreed to get digital
// content right away and acknowledged that this ends that right: the EU, the EEA and the UK
export const WITHDRAWAL_DAYS = 14;
const WITHDRAWAL_COUNTRIES = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB".split(" "),
);

/**
 * When the buyer must agree to immediate access before this purchase's first download or license key: the day
 * the 14 days are over, when it unlocks by itself. Null when nothing is asked: the store hasn't turned this on,
 * the order isn't from one of those countries, the buyer already agreed, or they already downloaded (a purchase
 * from before the store turned this on).
 */
export function consentUntil(
  settings: Pick<DeliverySettings, "eu_consent"> | null | undefined,
  grant: Pick<Grant, "date_consent" | "date_last_download">,
  order: Pick<Order, "billing" | "shipping" | "date_created">,
  now = new Date(),
): string | null {
  if (!settings?.eu_consent || grant.date_consent || grant.date_last_download || !order.date_created) {
    return null;
  }

  const country = (order.billing?.country ?? order.shipping?.country ?? "").toUpperCase();
  const until = new Date(new Date(order.date_created).getTime() + WITHDRAWAL_DAYS * DAY_MS);

  return WITHDRAWAL_COUNTRIES.has(country) && until > now ? until.toISOString() : null;
}

export const CONSENT_NEEDED = "Agree to immediate access first, on your downloads page.";

/** Downloads left for one deliverable, or null when unlimited. */
export function downloadsLeft(grant: Grant, deliverableId: string): number | null {
  if (!grant.download_limit) {
    return null;
  }

  const used = grant.download_counts?.[deliverableId] ?? 0;

  return Math.max(grant.download_limit - used, 0);
}

// Downloading the same file again this soon is a retry, not another download
export const RETRY_WINDOW_MS = 30 * 60_000;

/** Whether the buyer downloaded this file in the last 30 minutes, so another try is a retry. */
export function isRetry(grant: Grant, deliverableId: string, now = new Date()): boolean {
  const last = grant.last_downloads?.[deliverableId];
  return Boolean(last && now.getTime() - new Date(last).getTime() < RETRY_WINDOW_MS);
}

export function downloadDenial(
  grant: Grant,
  order: Pick<Order, "canceled" | "refunded">,
  deliverableId: string,
  now = new Date(),
): Denial | null {
  return (
    grantDenial(grant, order, now) ??
    // A retry of the last download still works when the limit is reached
    (downloadsLeft(grant, deliverableId) === 0 && !isRetry(grant, deliverableId, now) ? "limit" : null)
  );
}

/** Only https destinations are delivered, so a link can't run script or open a local file. */
export function isSafeLink(url: unknown): url is string {
  if (typeof url !== "string") {
    return false;
  }

  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
