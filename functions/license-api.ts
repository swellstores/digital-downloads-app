import { grantsPath } from "./lib/grants";
import { formInput } from "./lib/http";
import { digitalConfig } from "./lib/access";
import { findKey, keyActivationLimit, keysPath } from "./lib/licenses";
import { publicKeys, signAnswer } from "./lib/signing";
import { isObjectId } from "./lib/tokens";
import type { Activation, Grant, LicenseKey, Product } from "./lib/types";

export const config: SwellConfig = {
  description: "License key API for your software: validate, activate and deactivate keys",
  route: {
    methods: ["post"],
    public: true,
  },
};

type Action = "validate" | "activate" | "deactivate";

/** An answer before it's sent: its HTTP status and body. */
interface Answer {
  http: number;
  body: Record<string, unknown>;
}
type Status = "active" | "revoked" | "expired" | "suspended" | "not_activated";

const ACTIONS: Action[] = ["validate", "activate", "deactivate"];

const STATUS_MESSAGES: Record<Exclude<Status, "active" | "not_activated">, string> = {
  revoked: "This license key has been revoked.",
  expired: "This license key has expired.",
  suspended: "This license key is paused because its subscription isn't active.",
};

/**
 * POST {action, key, product_id?, instance_id?, name?}, as JSON or form-encoded.
 *
 * validate:   whether the key may be used now. With product_id, a key for
 *             another product is refused. With instance_id, a key that has an
 *             activation limit is only valid where it was activated.
 * activate:   records instance_id (a machine id, site URL, etc.) against the
 *             key's activation limit. Activating the same instance again is a no-op.
 * deactivate: frees instance_id's activation, even on an expired or paused key.
 *
 * Keys match whatever their case or spacing. Site addresses match without
 * their scheme, "www." or trailing slash.
 *
 * Responses always include `valid`; errors add `error` and `message`.
 */
export async function post(req: SwellRequest) {
  const body = formInput(req.body);

  // The public keys signed answers can be checked with
  if (body.action === "keys") {
    return { keys: await publicKeys(req) };
  }

  const signed = String(body.v ?? "") === "2";
  const nonce = typeof body.nonce === "string" ? body.nonce.slice(0, 100) : "";

  if (signed && !nonce) {
    return send({ http: 400, body: { valid: false, error: "nonce_required", message: "Send a nonce to get a signed answer." } });
  }

  const result = await answer(req, body);

  if (!signed) {
    return send(result);
  }

  // The nonce and time inside the signed bytes stop an old "valid" being replayed
  const envelope = await signAnswer(req, { ...result.body, nonce, issued_at: new Date().toISOString() });

  return new SwellResponse(envelope, { status: result.http });
}

function send(result: Answer) {
  return result.http === 200 ? result.body : new SwellResponse(result.body, { status: result.http });
}

async function answer(req: SwellRequest, body: Record<string, any>): Promise<Answer> {
  const action = body.action as Action;
  const key = typeof body.key === "string" ? body.key.trim() : "";

  if (!ACTIONS.includes(action)) {
    return failure(400, "invalid_action", "action must be validate, activate or deactivate.");
  }

  if (!key || key.length > 200) {
    return failure(400, "invalid_key", "Send the license key as key.");
  }

  const license = await findKey(req, key);

  // Unclaimed pool keys don't belong to anyone yet
  if (!license || license.status === "available") {
    return failure(404, "not_found", "License key not found.");
  }

  // A key for a cheaper product mustn't unlock another one
  if (isObjectId(body.product_id) && body.product_id !== license.product_id) {
    return failure(403, "product_mismatch", "This license key is for a different product.");
  }

  const instanceId = typeof body.instance_id === "string" ? normalizeInstance(body.instance_id) : "";

  if (instanceId.length > 200) {
    return failure(400, "instance_id_required", "Send an instance_id that identifies the device or site.");
  }

  const activations = license.activations ?? [];
  const existing = activations.some((activation) => normalizeInstance(activation.instance_id) === instanceId);
  const status = await licenseStatus(req, license);

  if (action === "validate") {
    // Valid only where it was activated, when the key counts activations
    if (status === "active" && instanceId && license.activation_limit && !existing) {
      return ok({ valid: false, ...describe(license, "not_activated") });
    }

    return ok({ valid: status === "active", ...describe(license, status) });
  }

  if (!instanceId) {
    return failure(400, "instance_id_required", "Send an instance_id that identifies the device or site.");
  }

  // A lapsed or paused key can still free its seats; a revoked one can't
  if (action === "deactivate" && status !== "revoked") {
    if (!existing) {
      return ok({ valid: status === "active", activated: false, ...describe(license, status) });
    }

    const updated = (await removeActivation(req, license, instanceId)) ?? (await findKey(req, key)) ?? license;

    return ok({ valid: status === "active", activated: false, ...describe(updated, status) });
  }

  if (status !== "active") {
    return failure(403, status, STATUS_MESSAGES[status as keyof typeof STATUS_MESSAGES], describe(license, status));
  }

  if (action === "activate") {
    if (existing) {
      return ok({ valid: true, activated: true, ...describe(license, status) });
    }

    // The product's limit as it is now, so raising a tier's limit reaches keys already sold
    const limit = await currentLimit(req, license);
    license.activation_limit = limit;

    if (limit && activations.length >= limit) {
      return failure(
        409,
        "activation_limit",
        "This license key is already active on the maximum number of devices.",
        describe(license, status),
      );
    }

    const activation: Activation = {
      instance_id: instanceId,
      name: typeof body.name === "string" ? body.name.trim().slice(0, 200) : null,
      date_created: new Date().toISOString(),
    };

    const updated = await addActivation(req, license, activation, limit);

    if (!updated) {
      // Another activation took the last seat, or added this one, first
      const fresh = (await findKey(req, key)) ?? license;
      const added = (fresh.activations ?? []).some((candidate) => normalizeInstance(candidate.instance_id) === instanceId);

      if (added) {
        return ok({ valid: true, activated: true, ...describe(fresh, status) });
      }

      return failure(
        409,
        "activation_limit",
        "This license key is already active on the maximum number of devices.",
        describe({ ...fresh, activation_limit: limit }, status),
      );
    }

    return ok({ valid: true, activated: true, ...describe(updated, status) });
  }

  return failure(400, "invalid_action", "action must be validate, activate or deactivate.");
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

/** The key's limit from its product's current settings; the stored limit when the product is gone. */
async function currentLimit(req: SwellRequest, license: LicenseKey): Promise<number | null> {
  const product: Product | null = await req.swell.get(`/products/${license.product_id}`);

  if (!product) {
    return license.activation_limit ?? null;
  }

  return keyActivationLimit(digitalConfig(product, req.appId!), license.variant_id, license.seats ?? 1);
}

async function licenseStatus(req: SwellRequest, license: LicenseKey): Promise<Status> {
  if (license.status === "revoked") {
    return "revoked";
  }

  if (license.date_expires && new Date(license.date_expires) <= new Date()) {
    return "expired";
  }

  if (license.grant_id) {
    const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${license.grant_id}`);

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
 * Adds an activation in one conditional write: it happens only while the key
 * has a free seat and doesn't already hold this instance, so two activations
 * at once can't both take the last seat. Null when the write didn't happen.
 */
async function addActivation(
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
async function removeActivation(req: SwellRequest, license: LicenseKey, instanceId: string): Promise<LicenseKey | null> {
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

function describe(license: LicenseKey, status: Status) {
  return {
    status,
    key: license.key,
    product_id: license.product_id,
    variant_id: license.variant_id ?? null,
    tier: license.tier ?? null,
    seats: license.seats ?? 1,
    activation_limit: license.activation_limit ?? null,
    activations_used: license.activations?.length ?? 0,
    instances: (license.activations ?? []).slice(0, 50).map((activation) => ({
      instance_id: activation.instance_id,
      name: activation.name ?? null,
      date_created: activation.date_created ?? null,
    })),
    date_expires: license.date_expires ?? null,
  };
}

function ok(body: Record<string, unknown>): Answer {
  return { http: 200, body };
}

function failure(
  status: number,
  error: string,
  message: string,
  extra: Record<string, unknown> = {},
): Answer {
  return { http: status, body: { valid: false, error, message, ...extra } };
}
