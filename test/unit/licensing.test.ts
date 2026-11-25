import { describe, expect, it } from "vitest";
import { post as licenseApi } from "../../functions/license-api";
import licenseGuard from "../../functions/license-guard";
import productActions from "../../functions/product-actions";
import { createFakeSwell, objectId } from "../helpers/fake-swell";
import { PATHS, request, seedProduct } from "../helpers/fixtures";

describe("license-api", () => {
  function setup(keyValues: Record<string, any> = {}, grantStatus = "active") {
    const fake = createFakeSwell();
    const grant = fake.seed(PATHS.grants, { order_id: objectId(), item_id: objectId(), product_id: objectId(), status: grantStatus });
    fake.seed(PATHS.keys, {
      key: "ABCDE-FGHJK-LMNPQ-RSTUV",
      product_id: grant.product_id,
      source: "generated",
      status: "assigned",
      grant_id: grant.id,
      activation_limit: 2,
      activations: [],
      ...keyValues,
    });
    return fake;
  }

  async function call(fake: ReturnType<typeof createFakeSwell>, body: Record<string, any>) {
    const result = await licenseApi(request(fake, { data: body }));
    // `status` in the body is the key's status, so the HTTP status goes under `http`
    return result instanceof Response ? { http: result.status, ...(await result.json()) } : { http: 200, ...result };
  }

  it("validates an assigned key", async () => {
    const result = await call(setup(), { action: "validate", key: " ABCDE-FGHJK-LMNPQ-RSTUV " });

    expect(result).toMatchObject({ http: 200, valid: true, activations_used: 0, activation_limit: 2 });
  });

  it("activates up to the limit, and activating the same instance again is a no-op", async () => {
    const fake = setup();
    const key = "ABCDE-FGHJK-LMNPQ-RSTUV";

    expect(await call(fake, { action: "activate", key, instance_id: "laptop" })).toMatchObject({ activated: true, activations_used: 1 });
    expect(await call(fake, { action: "activate", key, instance_id: "laptop" })).toMatchObject({ activated: true, activations_used: 1 });
    expect(await call(fake, { action: "activate", key, instance_id: "desktop" })).toMatchObject({ activations_used: 2 });
    expect(await call(fake, { action: "activate", key, instance_id: "tablet" })).toMatchObject({
      http: 409,
      valid: false,
      error: "activation_limit",
    });

    expect(await call(fake, { action: "deactivate", key, instance_id: "laptop" })).toMatchObject({ activated: false, activations_used: 1 });
    expect(await call(fake, { action: "activate", key, instance_id: "tablet" })).toMatchObject({ activated: true, activations_used: 2 });
  });

  it.each([
    [{ status: "revoked" }, "active", "revoked"],
    [{ date_expires: "2020-01-01T00:00:00.000Z" }, "active", "expired"],
    [{}, "suspended", "suspended"],
  ])("reports key %o with grant %s as %s", async (keyValues, grantStatus, status) => {
    const fake = setup(keyValues, grantStatus);
    const key = "ABCDE-FGHJK-LMNPQ-RSTUV";

    expect(await call(fake, { action: "validate", key })).toMatchObject({ valid: false, status });
    expect(await call(fake, { action: "activate", key, instance_id: "x" })).toMatchObject({ http: 403, error: status });
  });

  it("doesn't reveal unsold pool keys", async () => {
    const fake = setup({ status: "available" });

    expect(await call(fake, { action: "validate", key: "ABCDE-FGHJK-LMNPQ-RSTUV" })).toMatchObject({ http: 404, error: "not_found" });
  });

  it("checks its input", async () => {
    const fake = setup();

    expect(await call(fake, { action: "delete", key: "x" })).toMatchObject({ http: 400, error: "invalid_action" });
    expect(await call(fake, { action: "validate" })).toMatchObject({ http: 400, error: "invalid_key" });
    expect(await call(fake, { action: "activate", key: "ABCDE-FGHJK-LMNPQ-RSTUV" })).toMatchObject({
      http: 400,
      error: "instance_id_required",
    });
  });
});

describe("license-api fixes", () => {
  const KEY = "ABCDE-FGHJK-LMNPQ-RSTUV";

  function setup(keyValues: Record<string, any> = {}, grantStatus = "active") {
    const fake = createFakeSwell();
    const grant = fake.seed(PATHS.grants, { order_id: objectId(), item_id: objectId(), product_id: objectId(), status: grantStatus });
    const license = fake.seed(PATHS.keys, {
      key: KEY,
      key_lookup: KEY.replace(/\s+/g, "").toUpperCase(),
      product_id: grant.product_id,
      source: "generated",
      status: "assigned",
      grant_id: grant.id,
      activation_limit: 2,
      activations: [],
      ...keyValues,
    });
    return { fake, license };
  }

  async function call(fake: ReturnType<typeof createFakeSwell>, body: unknown) {
    const result = await licenseApi(request(fake, { data: body as Record<string, any> }));
    return result instanceof Response ? { http: result.status, ...(await result.json()) } : { http: 200, ...result };
  }

  it("matches keys typed in lower case or with spaces, and keys saved before lookups existed", async () => {
    const { fake } = setup();
    expect(await call(fake, { action: "validate", key: "abcde-fghjk-lmnpq-rstuv " })).toMatchObject({ valid: true });

    const legacy = setup({ key_lookup: undefined });
    expect(await call(legacy.fake, { action: "validate", key: KEY })).toMatchObject({ valid: true });
  });

  it("refuses a key sent for another product", async () => {
    const { fake } = setup();
    expect(await call(fake, { action: "validate", key: KEY, product_id: objectId() })).toMatchObject({
      http: 403,
      valid: false,
      error: "product_mismatch",
    });
  });

  it("is valid only where it was activated when the client sends its instance", async () => {
    const { fake } = setup();
    expect(await call(fake, { action: "validate", key: KEY, instance_id: "site.example" })).toMatchObject({
      valid: false,
      status: "not_activated",
    });

    await call(fake, { action: "activate", key: KEY, instance_id: "https://www.Site.example/" });
    expect(await call(fake, { action: "validate", key: KEY, instance_id: "site.example" })).toMatchObject({
      valid: true,
      activations_used: 1,
    });
  });

  it("counts one seat for a site however its address is written", async () => {
    const { fake } = setup();
    await call(fake, { action: "activate", key: KEY, instance_id: "https://www.shop.example/" });
    expect(await call(fake, { action: "activate", key: KEY, instance_id: "shop.example" })).toMatchObject({ activations_used: 1 });
  });

  it("lets an expired or paused key free a seat, but not a revoked one", async () => {
    const expired = setup({ date_expires: "2020-01-01T00:00:00.000Z", activations: [{ instance_id: "laptop" }] });
    expect(await call(expired.fake, { action: "deactivate", key: KEY, instance_id: "laptop" })).toMatchObject({
      valid: false,
      activated: false,
      activations_used: 0,
    });

    const paused = setup({ activations: [{ instance_id: "laptop" }] }, "suspended");
    expect(await call(paused.fake, { action: "deactivate", key: KEY, instance_id: "laptop" })).toMatchObject({ activations_used: 0 });

    const revoked = setup({ status: "revoked", activations: [{ instance_id: "laptop" }] });
    expect(await call(revoked.fake, { action: "deactivate", key: KEY, instance_id: "laptop" })).toMatchObject({
      http: 403,
      error: "revoked",
    });
  });

  it("accepts form-encoded bodies", async () => {
    const { fake } = setup();
    expect(await call(fake, `action=validate&key=${encodeURIComponent(KEY)}`)).toMatchObject({ valid: true });
  });
});

describe("license-api signed answers", () => {
  const KEY = "ABCDE-FGHJK-LMNPQ-RSTUV";

  function setup() {
    const fake = createFakeSwell();
    const grant = fake.seed(PATHS.grants, { order_id: objectId(), item_id: objectId(), product_id: objectId(), status: "active" });
    fake.seed(PATHS.keys, { key: KEY, key_lookup: KEY, product_id: grant.product_id, source: "generated", status: "assigned", grant_id: grant.id });
    return fake;
  }

  async function raw(fake: ReturnType<typeof createFakeSwell>, body: Record<string, any>) {
    const result = await licenseApi(request(fake, { data: body }));
    return result instanceof Response ? { http: result.status, json: await result.json() } : { http: 200, json: result };
  }

  it("signs the answer, with the nonce, so a client holding the public key can verify it", async () => {
    const fake = setup();
    const { json: keys } = await raw(fake, { action: "keys" });
    const { http, json: envelope } = await raw(fake, { action: "validate", key: KEY, v: 2, nonce: "n-123" });

    expect(http).toBe(200);
    expect(envelope.kid).toBe(keys.keys[0].kid);

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: keys.keys[0].x },
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const bytes = Uint8Array.from(atob(envelope.data), (c) => c.charCodeAt(0));
    const sig = Uint8Array.from(atob(envelope.sig), (c) => c.charCodeAt(0));

    expect(await crypto.subtle.verify({ name: "Ed25519" }, publicKey, sig, bytes)).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({ valid: true, nonce: "n-123", issued_at: expect.any(String) });
  });

  it("keeps one signing key across requests, and asks signed callers for a nonce", async () => {
    const fake = setup();
    await raw(fake, { action: "validate", key: KEY, v: 2, nonce: "a" });
    await raw(fake, { action: "validate", key: KEY, v: 2, nonce: "b" });

    expect(fake.all(PATHS.signingKeys)).toHaveLength(1);
    expect(await raw(fake, { action: "validate", key: KEY, v: 2 })).toMatchObject({ http: 400, json: { error: "nonce_required" } });
  });

  it("keeps the unsigned answer for callers that don't ask for v2", async () => {
    expect(await raw(setup(), { action: "validate", key: KEY })).toMatchObject({ http: 200, json: { valid: true } });
  });
});

describe("license-guard", () => {
  function setup(available: number) {
    const fake = createFakeSwell();
    const { product } = seedProduct(fake, { name: "Pro Plugin", app: { license_enabled: true, license_source: "pool" } });
    for (let i = 0; i < available; i++) {
      fake.seed(PATHS.keys, { key: `K${i}`, product_id: product.id, source: "pool", status: "available", claims: 0 });
    }
    return { fake, product };
  }

  it("stops an order the pool can't cover", async () => {
    const { fake, product } = setup(1);
    const req = request(fake, { data: { items: [{ product_id: product.id, quantity: 2 }], $event: { type: "order.created", hook: "before" } } });

    await expect(licenseGuard(req)).rejects.toMatchObject({
      name: "SwellRejection",
      code: "license_keys_sold_out",
      status: 409,
      message: "Only 1 of Pro Plugin left.",
    });
  });

  it("counts keys for any variant once across the cart", async () => {
    const { fake, product } = setup(1);
    const req = request(fake, {
      data: { items: [{ product_id: product.id, variant_id: objectId(), quantity: 1 }, { product_id: product.id, variant_id: objectId(), quantity: 1 }] },
    });

    await expect(licenseGuard(req)).rejects.toMatchObject({ code: "license_keys_sold_out", message: "Only 1 of Pro Plugin left." });
  });

  it("lets covered orders, other products and renewals through", async () => {
    const { fake, product } = setup(2);
    const other = fake.seed("/products", { name: "Poster" });

    await expect(licenseGuard(request(fake, { data: { items: [{ product_id: product.id, quantity: 2 }] } }))).resolves.toBeUndefined();
    await expect(licenseGuard(request(fake, { data: { items: [{ product_id: other.id, quantity: 9 }] } }))).resolves.toBeUndefined();
    await expect(
      licenseGuard(request(fake, { data: { subscription_id: objectId(), items: [{ product_id: product.id, quantity: 9 }] } })),
    ).resolves.toBeUndefined();
  });
});

describe("product actions", () => {
  function importKeys(fake: ReturnType<typeof createFakeSwell>, productId: string, keys: string) {
    return productActions(
      request(fake, {
        data: { keys, $action: { id: "import_keys", source: "record", collection: "products", record_id: productId, user_id: "u1" } },
      }),
    );
  }

  it("imports pool keys, skipping blanks, repeats and keys already in the app", async () => {
    const fake = createFakeSwell();
    const { product } = seedProduct(fake);
    fake.seed(PATHS.keys, { key: "EXISTING", product_id: objectId(), source: "pool", status: "assigned" });

    await expect(importKeys(fake, product.id, "AAA\n\nBBB\r\nAAA, EXISTING")).resolves.toEqual({
      message: "Imported 2 keys; skipped 1 that already exist. 2 available to sell.",
    });
    expect(fake.all(PATHS.keys).filter((key) => key.product_id === product.id).map((key) => key.key)).toEqual(["AAA", "BBB"]);
  });

  it("queues update emails", async () => {
    const fake = createFakeSwell();
    const { product } = seedProduct(fake);

    await productActions(
      request(fake, {
        data: {
          message: "  New presets  ",
          reset_counts: true,
          $action: { id: "notify_buyers", source: "record", collection: "products", record_id: product.id, user_id: "u1" },
        },
      }),
    );

    expect(fake.all(PATHS.jobs)).toMatchObject([
      { product_id: product.id, message: "New presets", reset_counts: true, status: "pending", date_next_batch: expect.any(String) },
    ]);
    // Due now, so the first batch goes out right away
    expect(Date.parse(fake.all(PATHS.jobs)[0].date_next_batch)).toBeLessThanOrEqual(Date.now());
  });
});
