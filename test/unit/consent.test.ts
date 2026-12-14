import { describe, expect, it } from "vitest";
import { get, post } from "../../functions/downloads";
import grantAccess from "../../functions/grant-access";
import { consentUntil } from "../../functions/lib/access";
import { post as storefront } from "../../functions/storefront";
import { createFakeSwell } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedOrder, seedProduct } from "../helpers/fixtures";

// Buyers in the EU, the EEA and the UK agree to immediate access before their first download or license key,
// when the store has turned that on

const CHECKOUT = "0123456789abcdef0123456789abcdef";
const DAY = 86_400_000;

function setup(options: { on?: boolean; country?: string; order?: Record<string, any>; grant?: Record<string, any> } = {}) {
  const fake = createFakeSwell({ settings: { delivery: { eu_consent: options.on ?? true } } });
  const { product, deliverables } = seedProduct(fake, {
    app: { license_enabled: true },
    deliverables: [{ name: "Presets", url: "https://example.com/presets.zip" }],
  });
  const { order, grant, token } = seedGrantedOrder(fake, product.id, {
    order: { guest: false, date_created: new Date().toISOString(), billing: { country: options.country ?? "DE" }, ...options.order },
    grant: options.grant,
  });
  fake.seed(PATHS.keys, { key: "KEY-ABC", product_id: product.id, source: "generated", status: "assigned", grant_id: grant.id, account_id: order.account_id });
  fake.seed("/carts", { checkout_id: CHECKOUT, order_id: order.id });

  return { fake, order, grant, token, file: deliverables[0] };
}

const call = (fake: ReturnType<typeof createFakeSwell>, accountId: string | null, body: Record<string, any>) =>
  storefront(request(fake, { data: { bridge: 1, ...body }, session: accountId ? { account_id: accountId } : {} })) as Promise<any>;

describe("when agreement is asked", () => {
  const order = { date_created: new Date().toISOString(), billing: { country: "FR" } };

  it("asks EU, EEA and UK orders only, and only when the store turned it on", () => {
    expect(consentUntil({ eu_consent: true }, {}, order)).toEqual(expect.any(String));
    expect(consentUntil({ eu_consent: true }, {}, { ...order, billing: { country: "gb" } })).toEqual(expect.any(String));
    expect(consentUntil({ eu_consent: true }, {}, { ...order, billing: null, shipping: { country: "NO" } })).toEqual(expect.any(String));
    expect(consentUntil({ eu_consent: true }, {}, { ...order, billing: { country: "US" } })).toBeNull();
    expect(consentUntil({ eu_consent: false }, {}, order)).toBeNull();
    expect(consentUntil(undefined, {}, order)).toBeNull();
  });

  it("stops asking once agreed, once downloaded, and when the 14 days are over", () => {
    expect(consentUntil({ eu_consent: true }, { date_consent: new Date().toISOString() }, order)).toBeNull();
    expect(consentUntil({ eu_consent: true }, { date_last_download: new Date().toISOString() }, order)).toBeNull();
    expect(consentUntil({ eu_consent: true }, {}, { ...order, date_created: new Date(Date.now() - 15 * DAY).toISOString() })).toBeNull();

    const until = consentUntil({ eu_consent: true }, {}, order)!;
    expect(new Date(until).getTime() - new Date(order.date_created).getTime()).toBe(14 * DAY);
  });
});

describe("agreeing in the account", () => {
  it("holds back keys and downloads until the buyer agrees", async () => {
    const { fake, order, grant, file } = setup();

    const before = await call(fake, order.account_id, { kind: "data", id: "downloads" });
    expect(before.products[0]).toMatchObject({ status: "consent", consent_order: "1001", consent_until: expect.any(String), keys: [], files: [{ name: "Presets", status: "consent" }] });
    expect(JSON.stringify(before)).not.toContain("KEY-ABC");

    expect(await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: file.id } })).toMatchObject({
      message: { tone: "error" },
    });
    expect(fake.find(PATHS.grants, grant.id)!.download_counts).toBeFalsy();

    expect(await call(fake, order.account_id, { kind: "action", id: "agree", input: { order: "1001" } })).toMatchObject({ reload: true, message: { tone: "success" } });
    expect(fake.find(PATHS.grants, grant.id)).toMatchObject({ date_consent: expect.any(String), consent_place: "account" });

    const after = await call(fake, order.account_id, { kind: "data", id: "downloads" });
    expect(after.products[0]).toMatchObject({ status: "active", consent_until: null, keys: [{ key: "KEY-ABC" }], files: [{ status: "active" }] });
    expect((await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: file.id } })).redirect).toBeTruthy();
  });

  it("asks nothing of a buyer elsewhere, or with the setting off", async () => {
    for (const options of [{ country: "US" }, { on: false }]) {
      const { fake, order } = setup(options);
      const library = await call(fake, order.account_id, { kind: "data", id: "downloads" });
      expect(library.products[0]).toMatchObject({ status: "active", keys: [{ key: "KEY-ABC" }] });
    }
  });

  it("doesn't let someone else agree for an order", async () => {
    const { fake, grant } = setup();

    expect(await call(fake, "5f8f8c1b2c3d4e5f60718299", { kind: "action", id: "agree", input: { order: "1001" } })).toMatchObject({ message: { tone: "error" } });
    expect(fake.find(PATHS.grants, grant.id)!.date_consent).toBeFalsy();
  });
});

describe("agreeing on the thank-you page", () => {
  const page = { kind: "data", id: "order", page: { type: "app", id: "order", params: { checkout: CHECKOUT } } };

  it("holds back, then shows, a guest's downloads", async () => {
    const { fake, grant, file } = setup({ order: { guest: true } });

    expect(await call(fake, null, page)).toMatchObject({ state: "ready", products: [{ status: "consent", keys: [] }] });
    expect(await call(fake, null, { kind: "action", id: "order_download", input: { checkout: CHECKOUT, grant: grant.id, file: file.id } })).toMatchObject({
      message: { tone: "error" },
    });

    expect(await call(fake, null, { kind: "action", id: "order_agree", input: { checkout: CHECKOUT } })).toMatchObject({ reload: true });
    expect(fake.find(PATHS.grants, grant.id)).toMatchObject({ consent_place: "confirmation" });
    expect(await call(fake, null, page)).toMatchObject({ products: [{ status: "active", keys: [{ key: "KEY-ABC" }] }] });
  });
});

describe("agreeing on the emailed page", () => {
  it("asks first, with no keys and no download buttons, then shows everything", async () => {
    const { fake, order, grant, token, file } = setup();

    const first = await ((await get(request(fake, { method: "GET", data: { order: order.id, token } }))) as Response).text();
    expect(first).toContain("Before you download");
    expect(first).toContain("Unlocks when you agree");
    expect(first).not.toContain("KEY-ABC");
    expect(first).not.toContain('name="deliverable"');

    const refused = (await post(request(fake, { method: "POST", data: { order: order.id, token, grant: grant.id, deliverable: file.id } }))) as Response;
    expect(refused.status).toBe(403);

    const agreed = await ((await post(request(fake, { method: "POST", data: { order: order.id, token, agree: "1" } }))) as Response).text();
    expect(agreed).toContain("Your downloads are ready");
    expect(agreed).toContain("KEY-ABC");
    expect(agreed).not.toContain("Before you download");
    expect(fake.find(PATHS.grants, grant.id)).toMatchObject({ consent_place: "email_page" });
  });
});

describe("the downloads email", () => {
  it("leaves the license key out until the buyer agrees, and says why", async () => {
    for (const [country, held] of [["DE", true], ["US", false]] as const) {
      const fake = createFakeSwell({ settings: { delivery: { eu_consent: true } } });
      const { product } = seedProduct(fake, { app: { license_enabled: true }, deliverables: [{ name: "Presets", url: "https://example.com/presets.zip" }] });
      const order = seedOrder(fake, [{ product_id: product.id }], { date_created: new Date().toISOString(), billing: { country } });

      await grantAccess(request(fake, { data: { ...order, $event: { type: "order.paid" } } }));

      const [item] = (fake.notifications[0] as any).data.downloads;
      expect(item.consent_needed).toBe(held);
      expect(item.license_keys).toHaveLength(held ? 0 : 1);
    }
  });
});
