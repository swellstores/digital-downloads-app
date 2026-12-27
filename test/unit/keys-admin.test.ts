import { describe, expect, it } from "vitest";
import { poolWhere } from "../../functions/lib/licenses";
import { deleteKey, exportKeys, importKeys, keyQueryFrom, keysPage, removeDevice, restoreKey, revokeKey } from "../../frontend/lib/keys";
import { APP_ID, createFakeSwell, matches, objectId, type FakeSwell } from "../helpers/fake-swell";
import { PATHS, request, seedProduct, STORE } from "../helpers/fixtures";

const DAY = 86_400_000;

// What a route or a page hands the library: the Backend client, the request's context, and `req` for functions/lib
function adminFor(fake: FakeSwell) {
  return {
    backend: fake.api,
    context: { appId: APP_ID, adminUrl: STORE.admin_url, environmentId: "test" },
    req: request(fake),
  } as unknown as Parameters<typeof keysPage>[0];
}

const query = (search = "") => keyQueryFrom(new URLSearchParams(search));

function setup(settings?: Record<string, any>) {
  const fake = createFakeSwell({ settings });
  const personal = objectId();
  const business = objectId();
  const { product: plugin } = seedProduct(fake, {
    name: "Pixel Plugin",
    app: { license_enabled: true, license_source: "generate", license_activation_limit: 1, license_tiers: [{ variant_id: business, activation_limit: 5 }] },
  });
  plugin.variants = [
    { id: personal, name: "Personal" },
    { id: business, name: "Business" },
  ];
  const { product: codes } = seedProduct(fake, { name: "Game Codes", app: { license_enabled: true, license_source: "pool" } });
  seedProduct(fake, { name: "Photo Course" });
  return { fake, admin: adminFor(fake), plugin, codes, personal, business };
}

function seedSold(fake: FakeSwell, productId: string, key: string, values: Record<string, any> = {}) {
  const order = fake.seed("/orders", { number: String(1000 + fake.all("/orders").length + 1) });
  return fake.seed(PATHS.keys, {
    key,
    key_lookup: key,
    product_id: productId,
    source: "generated",
    status: "assigned",
    order_id: order.id,
    activations: [],
    activation_count: 0,
    date_assigned: new Date().toISOString(),
    ...values,
  });
}

const seedUnsold = (fake: FakeSwell, productId: string, key: string, values: Record<string, any> = {}) =>
  fake.seed(PATHS.keys, { key, key_lookup: key, product_id: productId, source: "pool", status: "available", claims: 0, ...values });

describe("importKeys", () => {
  it("stores keys the way checkout sells them", async () => {
    const { fake, admin, codes } = setup();

    await expect(importKeys(admin, { product_id: codes.id, keys: ["aaaa-1111", " BBBB-2222 "] })).resolves.toEqual({ imported: 2, skipped: 0, left: 2 });

    const keys = fake.all(PATHS.keys);
    expect(keys[0]).toMatchObject({ key: "aaaa-1111", key_lookup: "AAAA-1111", product_id: codes.id, source: "pool", status: "available", claims: 0 });
    expect(keys[1].key).toBe("BBBB-2222");
    // Keys for any variant are stored without variant_id, which the query that claims a key for an order relies on
    expect(keys.every((key) => !("variant_id" in key) && matches(key, poolWhere(codes.id)))).toBe(true);
  });

  it("skips keys that are already there, compared without case or spaces", async () => {
    const { fake, admin, codes, plugin } = setup();
    seedUnsold(fake, codes.id, "AAAA-1111");
    // Another product's key counts too: a key validates for one product only
    seedSold(fake, plugin.id, "CCCC-3333");
    // Saved before key_lookup existed: caught by the key's own unique check
    fake.seed(PATHS.keys, { key: "DDDD-4444", product_id: codes.id, source: "pool", status: "available", claims: 0 });

    const result = await importKeys(admin, { product_id: codes.id, keys: ["aaaa-1111", "cccc 3333", "CCCC-3333", "DDDD-4444", "EEEE-5555", "eeee-5555", ""] });

    // "cccc 3333" has no dash, so it is a key of its own; "eeee-5555" repeats the one before it
    expect(result).toEqual({ imported: 2, skipped: 3, left: 4 });
    expect(fake.all(PATHS.keys).map((key) => key.key)).toEqual(["AAAA-1111", "CCCC-3333", "DDDD-4444", "cccc 3333", "EEEE-5555"]);
  });

  it("keeps the variant only when one is chosen", async () => {
    const { fake, admin, plugin, business } = setup();

    await importKeys(admin, { product_id: plugin.id, variant_id: business, keys: ["BIZ-0001"] });

    expect(fake.all(PATHS.keys)[0].variant_id).toBe(business);
    await expect(importKeys(admin, { product_id: plugin.id, variant_id: objectId(), keys: ["BIZ-0002"] })).rejects.toThrow("variant");
  });

  it("refuses an empty list, too many keys and a missing product", async () => {
    const { admin, codes } = setup();

    await expect(importKeys(admin, { product_id: codes.id, keys: [" "] })).rejects.toThrow("at least one key");
    await expect(importKeys(admin, { product_id: codes.id, keys: Array.from({ length: 201 }, (_, i) => `K-${i}`) })).rejects.toThrow("200");
    await expect(importKeys(admin, { product_id: objectId(), keys: ["K-1"] })).rejects.toThrow("no longer exists");
  });
});

describe("keysPage", () => {
  function seeded() {
    const store = setup({ licenses: { low_stock_threshold: 2 } });
    const { fake, plugin, codes, personal, business } = store;
    seedSold(fake, plugin.id, "SOLD-0001", { variant_id: business, tier: "Business", activations: [{ instance_id: "shop.example.com", name: "Shop", date_created: new Date().toISOString() }] });
    seedSold(fake, plugin.id, "SOLD-0002", { variant_id: personal, date_expires: new Date(Date.now() - DAY).toISOString() });
    seedSold(fake, plugin.id, "GONE-0003", { status: "revoked", reason: "order" });
    seedSold(fake, codes.id, "CODE-0001", { source: "pool", claims: 1 });
    seedUnsold(fake, codes.id, "CODE-0002");
    seedUnsold(fake, codes.id, "CODE-0003");
    return store;
  }

  it("counts each status and lists sold keys first", async () => {
    const { admin } = seeded();

    const { list } = await keysPage(admin, query());

    expect(list.counts).toEqual({ assigned: 3, available: 2, revoked: 1, all: 6 });
    expect(list.count).toBe(3);
    expect(list.keys.map((row) => row.key).sort()).toEqual(["CODE-0001", "SOLD-0001", "SOLD-0002"]);
  });

  it("gives the same counts whichever status is listed", async () => {
    const { admin } = seeded();

    for (const status of ["available", "revoked", "all"]) {
      expect((await keysPage(admin, query(`status=${status}`))).list.counts).toEqual({ assigned: 3, available: 2, revoked: 1, all: 6 });
    }
  });

  it("describes a row: its product, tier, order, devices and whether it has expired", async () => {
    const { fake, admin, plugin } = seeded();

    const rows = (await keysPage(admin, query("status=all"))).list.keys;
    const row = (key: string) => rows.find((candidate) => candidate.key === key)!;

    expect(row("SOLD-0001")).toMatchObject({
      product: { id: plugin.id, name: "Pixel Plugin" },
      tier: "Business",
      status: "assigned",
      order: fake.all("/orders")[0].number,
      devices: [{ id: "shop.example.com", name: "Shop" }],
      // The Business tier's limit, from the product's settings
      device_limit: 5,
    });
    // An unsold or untiered key takes its variant's name from the product
    expect(row("SOLD-0002")).toMatchObject({ tier: "Personal", status: "expired", device_limit: 1 });
    expect(row("CODE-0002")).toMatchObject({ imported: true, status: "available", order: null, device_limit: null });
  });

  it("filters by product, and finds a key by its text or how it starts", async () => {
    const { admin, codes } = seeded();

    const byProduct = await keysPage(admin, query(`product=${codes.id}&status=all`));
    expect(byProduct.list.counts).toEqual({ assigned: 1, available: 2, revoked: 0, all: 3 });
    expect(byProduct.product).toMatchObject({ id: codes.id, name: "Game Codes" });

    // A search looks through every status
    expect((await keysPage(admin, query("search=sold-0002"))).list.keys.map((row) => row.key)).toEqual(["SOLD-0002"]);
    expect((await keysPage(admin, query("search=code-"))).list.counts).toEqual({ assigned: 1, available: 2, revoked: 0, all: 3 });
    expect((await keysPage(admin, query("search=code-&status=available"))).list.count).toBe(2);
    expect((await keysPage(admin, query("search=code-&page=2"))).list).toMatchObject({ page: 1, keys: [{}, {}, {}] });
  });

  it("shows what each product with keys has sold and has left", async () => {
    const { fake, admin, codes } = seeded();

    const page = await keysPage(admin, query());

    expect(page.low_stock).toBe(2);
    expect(page.product_count).toBe(2);
    expect(page.products).toMatchObject([
      { name: "Game Codes", imported: true, left: 2, sold: 1 },
      { name: "Pixel Plugin", imported: false, left: 0, sold: 2 },
    ]);

    // A key an order is claiming is no longer for sale
    await fake.api.put(`${PATHS.keys}/${fake.all(PATHS.keys).find((key) => key.key === "CODE-0003")!.id}`, { claims: 1 });
    expect((await keysPage(admin, query())).products.find((product) => product.id === codes.id)).toMatchObject({ left: 1 });
  });

  it("still counts each product exactly when the store has more keys than one read holds", async () => {
    const { fake, admin } = seeded();
    const { product: bulk } = seedProduct(fake, { name: "Bulk Codes", app: { license_enabled: true, license_source: "pool" } });
    for (let i = 0; i < 1200; i++) seedUnsold(fake, bulk.id, `BULK-${i}`);

    expect((await keysPage(admin, query())).products).toMatchObject([
      { name: "Bulk Codes", left: 1200, sold: 0 },
      { name: "Game Codes", left: 2, sold: 1 },
      { name: "Pixel Plugin", left: 0, sold: 2 },
    ]);
  });

  it("exports the matching keys as CSV", async () => {
    const { fake, admin, codes } = seeded();

    const csv = await exportKeys(admin, query(`product=${codes.id}&status=all`));
    const lines = csv.trim().split("\r\n");

    expect(lines[0]).toBe("Key,Product,Tier,Status,Order number,Devices used,Device limit,Expires");
    expect(lines.slice(1).sort()).toEqual([`CODE-0001,Game Codes,,Sold,${fake.all("/orders")[3].number},0,Unlimited,`, "CODE-0002,Game Codes,,Available,,,,", "CODE-0003,Game Codes,,Available,,,,"]);
  });
});

describe("one key", () => {
  it("revokes a sold key on its own, and restores it", async () => {
    const { fake, admin, plugin } = setup();
    const key = seedSold(fake, plugin.id, "SOLD-0001");

    await expect(revokeKey(admin, key.id)).resolves.toMatchObject({ status: "revoked" });
    expect(fake.find(PATHS.keys, key.id)).toMatchObject({ status: "revoked", reason: "admin" });
    await expect(revokeKey(admin, key.id)).rejects.toThrow("Only a sold key");

    await expect(restoreKey(admin, key.id)).resolves.toMatchObject({ status: "assigned" });
    expect(fake.find(PATHS.keys, key.id)).toMatchObject({ status: "assigned", reason: null });
    await expect(restoreKey(admin, key.id)).rejects.toThrow("isn't revoked");
  });

  it("restores an expired key as expired", async () => {
    const { fake, admin, plugin } = setup();
    const key = seedSold(fake, plugin.id, "SOLD-0001", { status: "revoked", reason: "admin", date_expires: new Date(Date.now() - DAY).toISOString() });

    await expect(restoreKey(admin, key.id)).resolves.toMatchObject({ status: "expired" });
  });

  it("removes a device, however its address was written", async () => {
    const { fake, admin, plugin } = setup();
    const key = seedSold(fake, plugin.id, "SOLD-0001", {
      activations: [{ instance_id: "https://www.shop.example.com/" }, { instance_id: "laptop-1" }],
      activation_count: 2,
    });

    await expect(removeDevice(admin, key.id, "https://www.shop.example.com/")).resolves.toMatchObject({ devices: [{ id: "laptop-1" }] });
    expect(fake.find(PATHS.keys, key.id)).toMatchObject({ activation_count: 1 });
    // Already gone: nothing changes
    await expect(removeDevice(admin, key.id, "shop.example.com")).resolves.toMatchObject({ devices: [{ id: "laptop-1" }] });
  });

  it("deletes only a key nobody has bought", async () => {
    const { fake, admin, plugin, codes } = setup();
    const sold = seedSold(fake, plugin.id, "SOLD-0001");
    const unsold = seedUnsold(fake, codes.id, "CODE-0001");

    await expect(deleteKey(admin, sold.id)).rejects.toThrow("can't be deleted");
    await deleteKey(admin, unsold.id);

    expect(fake.all(PATHS.keys).map((key) => key.key)).toEqual(["SOLD-0001"]);
    await expect(deleteKey(admin, unsold.id)).rejects.toThrow("no longer exists");
  });
});
