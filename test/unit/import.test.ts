import { describe, expect, it } from "vitest";
import { countOrders, giveOrdersAccess, importBuyers, matchProducts } from "../../frontend/lib/import";
import { adminFor } from "../helpers/admin";
import { createFakeSwell } from "../helpers/fake-swell";
import { PATHS, seedOrder, seedProduct } from "../helpers/fixtures";

function setup() {
  const fake = createFakeSwell({ settings: {} });
  const { product } = seedProduct(fake, { name: "Pixel Plugin", app: { license_enabled: true }, deliverables: [{ name: "Plugin", url: "https://example.com/plugin.zip" }] });
  fake.find("/products", product.id)!.sku = "PIXEL";
  return { fake, admin: adminFor(fake), product };
}

describe("import buyers from a CSV", () => {
  it("gives each buyer a history order with their downloads, and keeps the key they already have", async () => {
    const { fake, admin, product } = setup();

    const result = await importBuyers(admin, {
      rows: [
        { line: 2, email: "Maya@Example.com", name: "Maya Okafor", product_id: product.id, date: "2026-03-14", key: "OLD-KEY-1" },
        { line: 3, email: "nope", product_id: product.id },
      ],
    });

    expect(result).toEqual({ added: 1, kept: 0, failed: [{ line: 3, reason: "The email address isn't valid" }] });
    const [order] = fake.all("/orders");
    // History, written like Migrate's orders, and a guest order: its downloads never show in an account
    expect(order).toMatchObject({ $migrate: true, guest: true, paid: true, grand_total: 0 });
    expect(fake.all("/accounts")).toMatchObject([{ email: "maya@example.com", first_name: "Maya", last_name: "Okafor" }]);
    expect(fake.all(PATHS.grants)).toMatchObject([{ order_id: order.id, product_id: product.id, status: "active" }]);
    expect(fake.all(PATHS.keys).map((key) => key.key)).toEqual(["OLD-KEY-1"]);
    // Nobody asked for emails
    expect(fake.notifications).toHaveLength(0);
  });

  it("adds nothing when the same file is imported again, and emails when asked", async () => {
    const { fake, admin, product } = setup();
    const rows = [{ line: 2, email: "maya@example.com", product_id: product.id, date: "2026-03-14" }];

    await importBuyers(admin, { rows, email: true });
    expect(fake.notifications).toHaveLength(1);
    expect(await importBuyers(admin, { rows, email: true })).toMatchObject({ added: 0, kept: 1 });
    expect(fake.all("/orders")).toHaveLength(1);
  });

  it("matches products by SKU or name", async () => {
    const { admin, product } = setup();
    const matches = await matchProducts(admin, ["pixel", "Pixel Plugin", "Unknown"]);
    expect([matches.pixel?.id, matches["Pixel Plugin"]?.id, matches.Unknown]).toEqual([product.id, product.id, null]);
  });
});

describe("orders from Migrate to Swell", () => {
  it("gives access to paid orders that have none, without emailing unless asked", async () => {
    const { fake, admin, product } = setup();
    seedOrder(fake, [{ product_id: product.id }], { date_created: "2025-01-01T00:00:00.000Z", migrated: true });
    seedOrder(fake, [{ product_id: product.id }], { date_created: "2025-02-01T00:00:00.000Z", migrated: true });

    expect(await countOrders(admin)).toEqual({ orders: 2, with_access: 0 });
    expect(await giveOrdersAccess(admin, {})).toEqual({ checked: 2, granted: 2, next: null });
    expect(fake.all(PATHS.grants)).toHaveLength(2);
    expect(fake.notifications).toHaveLength(0);
    expect(await countOrders(admin)).toEqual({ orders: 2, with_access: 2 });
    // Run again: nothing left to do
    expect(await giveOrdersAccess(admin, {})).toMatchObject({ granted: 0 });
  });
});
