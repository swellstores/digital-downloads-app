import { addDays } from "./access";
import { isUniqueViolation } from "./errors";
import type { Activation, DigitalConfig, Grant, LicenseKey, Page, Subscription } from "./types";
import { normalizeKey } from "./key-text";
import { notifyId } from "./links";
import { mapLimit } from "./util";

export { normalizeKey };

export const DEFAULT_PATTERN = "XXXXX-XXXXX-XXXXX-XXXXX";

// 16 characters from a 32-character alphabet is 80 bits, too many to guess
const MIN_RANDOM_CHARS = 16;

// No 0/O or 1/I, so keys survive being read aloud or retyped
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function keysPath(req: Pick<SwellRequest, "appId">): string {
  return `/apps/${req.appId}/license-keys`;
}


/**
 * The key a buyer's software sent. Keys are found by `key_lookup`; keys saved
 * before it existed are found by their exact text.
 */
export async function findKey(req: SwellRequest, key: string): Promise<LicenseKey | null> {
  const lookup = normalizeKey(key);
  const [byLookup] = await listKeys(req, { key_lookup: lookup }, 1);

  if (byLookup) {
    return byLookup;
  }

  const [exact] = await listKeys(req, { key: key.trim() }, 1);

  return exact ?? null;
}

/**
 * Each X in the pattern becomes a random character. Patterns with fewer than
 * 16 Xs fall back to the default so keys can't be guessed.
 */
export function generateKey(pattern?: string | null): string {
  const template =
    pattern && (pattern.match(/X/g)?.length ?? 0) >= MIN_RANDOM_CHARS
      ? pattern
      : DEFAULT_PATTERN;

  const random = crypto.getRandomValues(new Uint8Array(template.length));

  // 256 is a multiple of 32, so masking keeps every character equally likely
  return template.replace(/X/g, (_match, offset: number) => ALPHABET[random[offset] & 31]);
}

export async function listKeys(
  req: SwellRequest,
  where: Record<string, unknown>,
  limit = 100,
): Promise<LicenseKey[]> {
  const page: Page<LicenseKey> | null = await req.swell.get(keysPath(req), { where, limit });

  return page?.results ?? [];
}

/**
 * Unclaimed pool keys for a variant, plus keys that fit any variant. Function
 * GET queries are sent as query strings, where `null` arrives as the string
 * "null", so keys for any variant are stored without variant_id and matched
 * with $exists.
 */
export function poolWhere(productId: string, variantId?: string | null) {
  const anyVariant = { variant_id: { $exists: false } };

  return {
    product_id: productId,
    source: "pool",
    status: "available",
    claims: 0,
    ...(variantId ? { $or: [{ variant_id: variantId }, anyVariant] } : anyVariant),
  };
}

export async function countAvailable(
  req: SwellRequest,
  productId: string,
  variantId?: string | null,
): Promise<number> {
  const page: Page<LicenseKey> | null = await req.swell.get(keysPath(req), {
    where: poolWhere(productId, variantId),
    limit: 1,
  });

  return page?.count ?? 0;
}

/** Activations one unit of a variant allows: its tier's limit, else the product's. Null is unlimited. */
export function activationLimitFor(config: DigitalConfig, variantId?: string | null): number | null {
  const tier = variantId ? config.license_tiers?.find((candidate) => candidate.variant_id === variantId) : undefined;

  return (tier ? tier.activation_limit : config.license_activation_limit) ?? null;
}

/** A key's whole limit: one unit's limit times the seats it covers. */
export function keyActivationLimit(config: DigitalConfig, variantId: string | null | undefined, seats = 1): number | null {
  const limit = activationLimitFor(config, variantId);

  return limit ? limit * Math.max(seats, 1) : null;
}

export interface IssueResult {
  issued: number;
  missing: number;
}

/**
 * Tops a grant up to one key per unit bought. `missing` counts keys it's still
 * owed because the product's pool ran out.
 */
export async function issueKeys(
  req: SwellRequest,
  grant: Grant,
  config: DigitalConfig,
  quantity: number,
  subscription?: Subscription | null,
  newGrant = false,
  graceDays = 0,
  tier: string | null = null,
): Promise<IssueResult> {
  // One key for the whole quantity, or one per unit
  const seatsFromQuantity = Boolean(config.license_seats_from_quantity) && config.license_source !== "pool";
  const seats = seatsFromQuantity ? Math.max(quantity, 1) : 1;
  const keyCount = seatsFromQuantity ? 1 : quantity;

  // A grant created moments ago can't have keys yet
  const existing = newGrant ? [] : await listKeys(req, { grant_id: grant.id }, keyCount);
  const needed = Math.max(keyCount - existing.length, 0);
  const now = new Date();

  const assignment = {
    status: "assigned",
    order_id: grant.order_id,
    item_id: grant.item_id,
    grant_id: grant.id,
    account_id: grant.account_id ?? null,
    subscription_id: subscription?.id ?? null,
    activation_limit: keyActivationLimit(config, grant.variant_id, seats),
    seats,
    tier,
    date_assigned: now.toISOString(),
    // Subscription keys stay valid through the paid period, plus a grace period
    // while the renewal payment settles, and are extended on renewal
    date_expires: subscription?.date_period_end
      ? subscriptionKeyExpiry(subscription.date_period_end, graceDays)
      : addDays(now, config.license_valid_days),
  };

  // A customer buying again keeps their key, extended, in place of one new key
  let renewed = 0;

  if (needed > 0 && newGrant && !subscription && config.license_renewal === "extend" && grant.account_id) {
    renewed = (await renewKey(req, grant, config, now)) ? 1 : 0;
  }

  // Several keys at once keeps large quantities inside the function timeout.
  // A timed-out run is retried, and the lookup above makes the retry top up.
  const results = await mapLimit(Array.from({ length: needed - renewed }), 5, async () => {
    if (config.license_source === "pool") {
      const key = await claimPoolKey(req, grant.product_id, grant.variant_id);

      if (!key) {
        return false;
      }

      // A key imported for any variant takes the variant it was sold as
      await req.swell.put(`${keysPath(req)}/${key.id}`, {
        ...assignment,
        ...(grant.variant_id && !key.variant_id ? { variant_id: grant.variant_id } : {}),
      });
      return true;
    }

    await createGeneratedKey(
      req,
      {
        ...assignment,
        product_id: grant.product_id,
        ...(grant.variant_id ? { variant_id: grant.variant_id } : {}),
        source: "generated",
      },
      config.license_pattern,
    );

    return true;
  });

  const issued = results.filter(Boolean).length;

  return { issued: issued + renewed, missing: needed - renewed - issued };
}

/** The customer's key for this product and variant that a repeat purchase extends, latest expiry first. */
export async function findRenewableKey(
  req: SwellRequest,
  accountId: string,
  productId: string,
  variantId?: string | null,
): Promise<LicenseKey | null> {
  const keys = await listKeys(req, { account_id: accountId, product_id: productId, status: "assigned" }, 50);
  const matching = keys
    .filter((key) => (key.variant_id ?? null) === (variantId ?? null) && !key.subscription_id)
    .sort((a, b) => String(b.date_expires ?? "9999").localeCompare(String(a.date_expires ?? "9999")));

  return matching[0] ?? null;
}

/**
 * Moves the customer's key to the new purchase and extends it: valid days from
 * its expiry, or from today when it has already expired. False when they have
 * no key to extend.
 */
async function renewKey(req: SwellRequest, grant: Grant, config: DigitalConfig, now: Date): Promise<boolean> {
  const key = await findRenewableKey(req, grant.account_id!, grant.product_id, grant.variant_id);

  if (!key) {
    return false;
  }

  const from = key.date_expires && new Date(key.date_expires) > now ? new Date(key.date_expires) : now;

  await req.swell.put(`${keysPath(req)}/${key.id}`, {
    order_id: grant.order_id,
    item_id: grant.item_id,
    grant_id: grant.id,
    date_expires: addDays(from, config.license_valid_days),
  });

  return true;
}

/**
 * `$inc` on `claims` is atomic, so of several orders racing for one key exactly
 * one gets back claims === 1. If concurrent claims leave every racer seeing 2,
 * that key is skipped rather than shared.
 */
async function claimPoolKey(
  req: SwellRequest,
  productId: string,
  variantId?: string | null,
): Promise<LicenseKey | null> {
  for (let round = 0; round < 5; round++) {
    const candidates = await listKeys(req, poolWhere(productId, variantId), 5);

    if (candidates.length === 0) {
      return null;
    }

    for (const candidate of candidates) {
      const claimed: LicenseKey | null = await req.swell.put(`${keysPath(req)}/${candidate.id}`, {
        $inc: { claims: 1 },
      });

      if (claimed?.claims === 1) {
        return claimed;
      }
    }
  }

  return null;
}

async function createGeneratedKey(
  req: SwellRequest,
  values: Record<string, unknown>,
  pattern?: string | null,
): Promise<LicenseKey> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const key = generateKey(pattern);

      return (await req.swell.post(keysPath(req), {
        ...values,
        key,
        key_lookup: normalizeKey(key),
      })) as LicenseKey;
    } catch (err) {
      if (!isUniqueViolation(err, "key")) {
        throw err;
      }
    }
  }

  throw new Error("Could not generate a unique license key");
}

/**
 * Moves the keys of the given grants from one status to another, for an
 * order-level change. Keys revoked this way are marked `reason: "order"`, and
 * restoring the order brings back only those: a key revoked on its own (a
 * leaked key, say) stays revoked.
 */
export async function setKeysStatus(
  req: SwellRequest,
  grantIds: string[],
  from: LicenseKey["status"],
  to: LicenseKey["status"],
): Promise<void> {
  if (grantIds.length === 0) {
    return;
  }

  const keys = (await listKeys(req, { grant_id: { $in: grantIds }, status: from }, 1000)).filter(
    // Keys revoked before reasons were kept count as revoked with their order
    (key) => to !== "assigned" || !key.reason || key.reason === "order",
  );

  await Promise.all(
    keys.map((key) =>
      req.swell.put(`${keysPath(req)}/${key.id}`, {
        status: to,
        reason: to === "revoked" ? "order" : null,
      }),
    ),
  );
}

/** When a subscription key stops validating: the period's end plus the grace days. */
export function subscriptionKeyExpiry(periodEnd: string, graceDays = 0): string {
  return new Date(new Date(periodEnd).getTime() + graceDays * 86_400_000).toISOString();
}

export async function extendSubscriptionKeys(
  req: SwellRequest,
  subscriptionId: string,
  periodEnd: string,
  graceDays = 0,
): Promise<void> {
  const keys = await listKeys(req, { subscription_id: subscriptionId, status: "assigned" });
  const dateExpires = subscriptionKeyExpiry(periodEnd, graceDays);

  await Promise.all(
    keys.map((key) =>
      req.swell.put(`${keysPath(req)}/${key.id}`, { date_expires: dateExpires }),
    ),
  );
}

export interface PoolUse {
  claimed: number;
  missing: number;
}

/**
 * Emails store admins when a sale takes a product's pool down to the warning
 * level, or leaves an order without the keys it paid for.
 */
export async function warnIfLow(
  req: SwellRequest,
  productId: string,
  variantId: string | null,
  use: PoolUse,
  threshold: number | null | undefined,
  orderNumber?: string,
): Promise<void> {
  // What's left for the variant sold: its own keys plus keys for any variant
  const available = await countAvailable(req, productId, variantId);
  const level = threshold ?? 0;
  const crossed = available <= level && available + use.claimed > level;

  if (!crossed && use.missing === 0) {
    return;
  }

  // An email is only sent with a write that changes the record
  await req.swell.put(`/products/${productId}`, {
    ...req.appValues({ date_keys_low_notified: new Date().toISOString() }),
    $notify: {
      id: await notifyId(req, "license-keys-low"),
      data: {
        available,
        missing: use.missing,
        order_number: use.missing > 0 ? orderNumber ?? null : null,
      },
    },
  });
}

export type KeyStatus = "active" | "revoked" | "expired" | "suspended";

/** Whether a sold key works now, from the key and its access. */
export async function keyStatus(req: SwellRequest, license: LicenseKey): Promise<KeyStatus> {
  if (license.status === "revoked") {
    return "revoked";
  }

  if (license.date_expires && new Date(license.date_expires) <= new Date()) {
    return "expired";
  }

  if (license.grant_id) {
    const grant: Grant | null = await req.swell.get(`/apps/${req.appId}/grants/${license.grant_id}`);

    // A canceled subscription's keys have expired; a paused one's are suspended
    if (grant?.status === "suspended") {
      return grant.reason === "subscription_canceled" ? "expired" : "suspended";
    }

    if (grant?.status === "revoked") {
      return "revoked";
    }
  }

  return "active";
}


/**
 * Site addresses compare without their scheme, "www." or trailing slash, so
 * https://www.example.com/ and example.com take one seat. Other ids (machine
 * ids) are only trimmed.
 */
export function normalizeInstance(value: string): string {
  const trimmed = value.trim();

  if (!/^https?:\/\//i.test(trimmed) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(trimmed)) {
    return trimmed;
  }

  return trimmed
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/**
 * Adds an activation in one conditional write: it happens only while the key
 * has a free seat and doesn't already hold this instance, so two activations
 * at once can't both take the last seat. Null when the write didn't happen.
 */
export async function addActivation(
  req: SwellRequest,
  license: LicenseKey,
  activation: Activation,
  limit: number | null,
): Promise<LicenseKey | null> {
  await countActivations(req, license);

  return req.swell.put(`${keysPath(req)}/${license.id}`, {
    $push: { activations: activation },
    $inc: { activation_count: 1 },
    where: {
      "activations.instance_id": { $ne: activation.instance_id },
      ...(limit ? { activation_count: { $lt: limit } } : {}),
    },
  });
}

/** Removes every activation of the instance, however its address was written. */
export async function removeActivation(req: SwellRequest, license: LicenseKey, instanceId: string): Promise<LicenseKey | null> {
  await countActivations(req, license);

  let updated: LicenseKey | null = null;

  for (const activation of license.activations ?? []) {
    if (normalizeInstance(activation.instance_id) !== instanceId) {
      continue;
    }

    updated =
      (await req.swell.put(`${keysPath(req)}/${license.id}`, {
        $pull: { activations: { instance_id: activation.instance_id } },
        $inc: { activation_count: -1 },
        where: { "activations.instance_id": activation.instance_id },
      })) ?? updated;
  }

  return updated;
}

/** Keys saved before activation_count existed get it once, from their activations. */
async function countActivations(req: SwellRequest, license: LicenseKey): Promise<void> {
  if (typeof license.activation_count === "number") {
    return;
  }

  await req.swell.put(`${keysPath(req)}/${license.id}`, {
    activation_count: license.activations?.length ?? 0,
    where: { activation_count: { $exists: false } },
  });
}


/**
 * Gives a purchase the license keys its buyer already holds from another
 * platform. A key the store already has is left as it is.
 */
export async function adoptKeys(
  req: SwellRequest,
  grant: Grant,
  config: DigitalConfig,
  keys: string[],
  tier: string | null,
): Promise<void> {
  const now = new Date();

  await mapLimit([...new Set(keys.map((key) => key.trim()).filter(Boolean))].slice(0, 100), 5, async (key) => {
    try {
      await req.swell.post(keysPath(req), {
        key,
        key_lookup: normalizeKey(key),
        product_id: grant.product_id,
        ...(grant.variant_id ? { variant_id: grant.variant_id } : {}),
        source: "generated",
        status: "assigned",
        order_id: grant.order_id,
        item_id: grant.item_id,
        grant_id: grant.id,
        account_id: grant.account_id ?? null,
        activation_limit: keyActivationLimit(config, grant.variant_id, 1),
        seats: 1,
        tier,
        date_assigned: now.toISOString(),
        date_expires: addDays(now, config.license_valid_days),
      });
    } catch (err) {
      if (!isUniqueViolation(err, "key")) {
        throw err;
      }
    }
  });
}
