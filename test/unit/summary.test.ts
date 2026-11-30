import { describe, expect, it } from "vitest";
import { CUSTOMER_LIMIT, customerSummary, orderSummary } from "../../frontend/lib/summary";
import { adminFor as admin } from "../helpers/admin";
import { APP_ID, createFakeSwell, objectId } from "../helpers/fake-swell";
import { PATHS, seedGrantedOrder, seedProduct } from "../helpers/fixtures";

const DAY = 86_400_000;
// The app's Buyers page in the test store's dashboard
const BUYERS = `https://test-store.swell.store/admin/test/app/${APP_ID}/buyers`;

describe("orderSummary", () => {
  it("describes each digital item: access, downloads used and left per file, and keys with their devices", async () => {
    const fake = createFakeSwell();
    const { product, deliverables } = seedProduct(fake, {
      deliverables: [
        { name: "Plugin", source: "bucket", filename: "plugin.zip", version: "3.4.0" },
        { name: "Docs", url: "https://example.com/docs" },
      ],
    });
    const [plugin, docs] = deliverables;
    const lastDownload = new Date(Date.now() - DAY).toISOString();
    const expires = new Date(Date.now() + 30 * DAY).toISOString();
    const { order, grant } = seedGrantedOrder(fake, product.id, {
      grant: { download_limit: 5, download_counts: { [plugin.id]: 2 }, last_downloads: { [plugin.id]: lastDownload }, date_last_download: lastDownload, date_expires: expires },
    });
    fake.seed(PATHS.keys, {
      key: "AAAAA-BBBBB",
      product_id: product.id,
      grant_id: grant.id,
      order_id: order.id,
      status: "assigned",
      activation_limit: 3,
      activations: [{ instance_id: "shop.example" }],
    });

    const summary = await orderSummary(admin(fake), order.id);

    expect(summary.manage_url).toBe(`${BUYERS}?search=1001`);
    expect(summary.items).toEqual([
      {
        id: grant.id,
        product: "Photo Course",
        variant: null,
        order_id: order.id,
        order_number: "1001",
        status: "active",
        date_expires: expires,
        date_last_download: lastDownload,
        date_consent: null,
        files: [
          { id: plugin.id, name: "Plugin", kind: "file", version: "3.4.0", downloads_used: 2, downloads_left: 3, date_last_download: lastDownload },
          { id: docs.id, name: "Docs", kind: "link", version: null, downloads_used: 0, downloads_left: 5, date_last_download: null },
        ],
        keys: [{ key: "AAAAA-BBBBB", status: "assigned", devices_used: 1, device_limit: 3 }],
      },
    ]);
  });

  it("says why access stopped: revoked, refunded or expired", async () => {
    const fake = createFakeSwell();
    const { product } = seedProduct(fake, { deliverables: [{ name: "Pack", url: "https://example.com/p" }] });
    const revoked = seedGrantedOrder(fake, product.id, { grant: { status: "revoked" } });
    const refunded = seedGrantedOrder(fake, product.id, { order: { refunded: true } });
    const expired = seedGrantedOrder(fake, product.id, { grant: { date_expires: new Date(Date.now() - DAY).toISOString() } });

    const statusOf = async (id: string) => (await orderSummary(admin(fake), id)).items.map((item) => item.status);
    expect(await statusOf(revoked.order.id)).toEqual(["revoked"]);
    expect(await statusOf(refunded.order.id)).toEqual(["refunded"]);
    expect(await statusOf(expired.order.id)).toEqual(["expired"]);
  });

  it("has no items for an order without digital products, and still links to Buyers", async () => {
    const fake = createFakeSwell();
    const order = fake.seed("/orders", { number: "2002", items: [] });

    expect(await orderSummary(admin(fake), order.id)).toEqual({
      items: [],
      manage_url: `${BUYERS}?search=2002`,
    });
  });

  it("refuses an id that isn't one, and an order that doesn't exist", async () => {
    const fake = createFakeSwell();
    await expect(orderSummary(admin(fake), "../accounts")).rejects.toMatchObject({ status: 400 });
    await expect(orderSummary(admin(fake), objectId())).rejects.toMatchObject({ status: 404 });
  });

  it("changes nothing", async () => {
    const fake = createFakeSwell();
    const { product } = seedProduct(fake, { deliverables: [{ name: "Pack", url: "https://example.com/p" }] });
    const { order, grant } = seedGrantedOrder(fake, product.id);
    const before = JSON.stringify([fake.find("/orders", order.id), fake.find(PATHS.grants, grant.id)]);

    await orderSummary(admin(fake), order.id);

    expect(JSON.stringify([fake.find("/orders", order.id), fake.find(PATHS.grants, grant.id)])).toBe(before);
    expect(fake.all(PATHS.events)).toHaveLength(0);
  });
});

describe("customerSummary", () => {
  it("lists what the customer has access to, newest first, with each order's number", async () => {
    const fake = createFakeSwell();
    const account = fake.seed("/accounts", { email: "maya@example.com" });
    const { product } = seedProduct(fake, { name: "Presets", deliverables: [{ name: "Pack", url: "https://example.com/p" }] });
    const older = seedGrantedOrder(fake, product.id, {
      order: { number: "1001", account_id: account.id },
      grant: { account_id: account.id, date_created: new Date(Date.now() - 9 * DAY).toISOString() },
    });
    const newer = seedGrantedOrder(fake, product.id, {
      order: { number: "1002", account_id: account.id, canceled: true },
      grant: { account_id: account.id, date_created: new Date(Date.now() - DAY).toISOString() },
    });
    // Someone else's purchase
    seedGrantedOrder(fake, product.id);

    const summary = await customerSummary(admin(fake), account.id);

    expect(summary.items.map((item) => [item.id, item.order_number, item.status, item.files.length])).toEqual([
      [newer.grant.id, "1002", "canceled", 1],
      [older.grant.id, "1001", "active", 1],
    ]);
    expect(summary.more).toBe(false);
    // The address is encoded, so it stays one search
    expect(summary.manage_url).toBe(`${BUYERS}?search=maya%40example.com`);
  });

  it("shows the newest purchases and says when there are more", async () => {
    const fake = createFakeSwell();
    const account = fake.seed("/accounts", { email: "fan@example.com" });
    const { product } = seedProduct(fake);
    for (let i = 0; i <= CUSTOMER_LIMIT; i++) {
      seedGrantedOrder(fake, product.id, { order: { account_id: account.id }, grant: { account_id: account.id } });
    }

    const summary = await customerSummary(admin(fake), account.id);

    expect(summary.items).toHaveLength(CUSTOMER_LIMIT);
    expect(summary.more).toBe(true);
  });

  it("is empty for a customer who bought nothing digital", async () => {
    const fake = createFakeSwell();
    const account = fake.seed("/accounts", { email: "new@example.com" });

    expect(await customerSummary(admin(fake), account.id)).toMatchObject({ items: [], more: false });
  });

  it("refuses a customer that doesn't exist", async () => {
    const fake = createFakeSwell();
    await expect(customerSummary(admin(fake), objectId())).rejects.toMatchObject({ status: 404 });
  });
});
