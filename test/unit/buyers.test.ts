import { describe, expect, it } from "vitest";
import { accessStatus, buyerAction, buyerDetail, buyerQueryFrom, downloadsUsed, listBuyers, listDownloads, searchFilter } from "../../frontend/lib/buyers";
import type { Grant } from "../../functions/lib/types";
import { APP_ID, APP_OBJECT_ID, createFakeSwell, objectId, type FakeSwell } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedProduct } from "../helpers/fixtures";

// What the Buyers page's routes get from adminRoute(), over the fake store
function adminOf(fake: FakeSwell) {
  return { backend: fake.api as any, req: request(fake), context: { appId: APP_ID } as any };
}

function countReads(fake: FakeSwell) {
  const get = fake.api.get;
  let reads = 0;
  (fake.api as any).get = (...args: Parameters<typeof get>) => {
    reads++;
    return get(...args);
  };
  return () => reads;
}

// A store with three purchases: Maya's ebook (active), Jonas's ebook (revoked) and Maya's plugin with a license key
function setup() {
  const fake = createFakeSwell({ settings: {} });
  const { product: ebook, deliverables } = seedProduct(fake, {
    name: "Ebook",
    deliverables: [
      { name: "PDF", url: "https://example.com/book.pdf" },
      { name: "EPUB", url: "https://example.com/book.epub" },
    ],
  });
  const { product: plugin } = seedProduct(fake, { name: "Plugin", app: { license_enabled: true } });
  const maya = fake.seed("/accounts", { name: "Maya Okafor", email: "maya@example.com" });
  const jonas = fake.seed("/accounts", { first_name: "Jonas", last_name: "Lindqvist", email: "jonas@example.com" });
  const [pdf, epub] = deliverables;

  const first = seedGrantedOrder(fake, ebook.id, {
    order: { number: "1001", account_id: maya.id },
    grant: { download_limit: 3, download_counts: { [pdf.id]: 3, [epub.id]: 1 }, date_created: "2026-01-01T00:00:00.000Z" },
  });
  const second = seedGrantedOrder(fake, ebook.id, {
    order: { number: "1002", account_id: jonas.id, guest: true },
    grant: { status: "revoked", reason: "admin", date_created: "2026-01-02T00:00:00.000Z" },
  });
  const third = seedGrantedOrder(fake, plugin.id, {
    order: { number: "1003", account_id: maya.id },
    grant: { date_expires: "2020-01-01T00:00:00.000Z", date_created: "2026-01-03T00:00:00.000Z" },
  });
  const key = fake.seed(PATHS.keys, {
    key: "KEY-1",
    product_id: plugin.id,
    source: "generated",
    status: "assigned",
    grant_id: third.grant.id,
    order_id: third.order.id,
    activation_limit: 2,
    activation_count: 1,
    activations: [{ instance_id: "shop.example.com", name: "Shop" }],
  });

  return { fake, admin: adminOf(fake), ebook, plugin, pdf, epub, maya, jonas, first, second, third, key };
}

const query = (text = "") => buyerQueryFrom(new URLSearchParams(text));

describe("buyerQueryFrom", () => {
  it("starts on active access, page 1", () => {
    expect(query()).toEqual({ status: "active", search: undefined, product: undefined, page: 1 });
  });

  it("keeps only filters it knows", () => {
    expect(query("status=gone&product=../orders&page=-4&search=%20%231001%20")).toEqual({ status: "active", search: "#1001", product: undefined, page: 1 });
    expect(query(`status=paused&product=${"a".repeat(24)}&page=3`)).toMatchObject({ status: "paused", product: "a".repeat(24), page: 3 });
  });
});

describe("accessStatus", () => {
  const grant = (values: Partial<Grant> = {}): Grant => ({ id: "g", order_id: "o", item_id: "i", product_id: "p", status: "active", download_limit: 2, ...values });
  const files = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];

  it("is used up only when every file is", () => {
    expect(accessStatus(grant({ download_counts: { a: 2, b: 1 } }), {}, files)).toBe("active");
    expect(accessStatus(grant({ download_counts: { a: 2, b: 5 } }), {}, files)).toBe("limit");
  });

  it("looks only at the files of the variant bought", () => {
    const other = [...files, { id: "c", name: "C", variant_id: "v2" }];
    expect(accessStatus(grant({ variant_id: "v1", download_counts: { a: 2, b: 2 } }), {}, other)).toBe("limit");
    expect(accessStatus(grant({ variant_id: "v2", download_counts: { a: 2, b: 2 } }), {}, other)).toBe("active");
  });

  it("never runs out without a limit, or without files", () => {
    expect(accessStatus(grant({ download_limit: null, download_counts: { a: 9, b: 9 } }), {}, files)).toBe("active");
    expect(accessStatus(grant(), {}, [])).toBe("active");
  });

  it("says why access is off before counting downloads", () => {
    const used = { a: 2, b: 2 };
    expect(accessStatus(grant({ status: "revoked", download_counts: used }), {}, files)).toBe("revoked");
    expect(accessStatus(grant({ status: "suspended", reason: "subscription_canceled" }), {}, files)).toBe("ended");
    expect(accessStatus(grant({ download_counts: used }), { refunded: true }, files)).toBe("refunded");
    expect(accessStatus(grant({ date_expires: "2026-01-01T00:00:00.000Z" }), {}, files, new Date("2026-06-01"))).toBe("expired");
  });

  it("adds up the downloads used", () => {
    expect(downloadsUsed(grant({ download_counts: { a: 2, b: 1 } }))).toBe(3);
    expect(downloadsUsed(grant())).toBe(0);
  });
});

describe("listBuyers", () => {
  it("lists active purchases, newest first, with their buyer, order and product", async () => {
    const { admin, first, third } = setup();

    const list = await listBuyers(admin, query());

    expect(list.buyers.map((row) => row.id)).toEqual([third.grant.id, first.grant.id]);
    expect(list.buyers[1]).toMatchObject({
      order_id: first.order.id,
      order_number: "1001",
      name: "Maya Okafor",
      email: "maya@example.com",
      guest: false,
      product: "Photo Course",
      variant: null,
      status: "active",
      downloads: 4,
      expires: null,
    });
    expect(list.buyers[0]).toMatchObject({ status: "expired", expires: "2020-01-01T00:00:00.000Z" });
    expect(list).toMatchObject({ count: 2, page: 1, pages: 1, counts: { active: 2, paused: 0, revoked: 1, all: 3 } });
  });

  it("counts every status whichever one is shown", async () => {
    const { admin, second } = setup();
    const counts = { active: 2, paused: 0, revoked: 1, all: 3 };

    const revoked = await listBuyers(admin, query("status=revoked"));
    expect(revoked.buyers).toHaveLength(1);
    expect(revoked.buyers[0]).toMatchObject({ id: second.grant.id, name: "Jonas Lindqvist", guest: true, status: "revoked" });
    expect(revoked.counts).toEqual(counts);

    expect((await listBuyers(admin, query("status=all"))).counts).toEqual(counts);
    expect(await listBuyers(admin, query("status=paused"))).toMatchObject({ buyers: [], counts });
  });

  it("shows a purchase as used up once every file is", async () => {
    const { fake, admin, first, epub } = setup();
    fake.find(PATHS.grants, first.grant.id)!.download_counts[epub.id] = 3;

    const list = await listBuyers(admin, query());

    expect(list.buyers.find((row) => row.id === first.grant.id)).toMatchObject({ status: "limit", downloads: 6 });
  });

  it("finds a buyer by email address, whatever its case", async () => {
    const { admin, first, third } = setup();

    const list = await listBuyers(admin, query("status=all&search=Maya@Example.com"));

    expect(list.buyers.map((row) => row.id).sort()).toEqual([first.grant.id, third.grant.id].sort());
    expect(list.counts).toEqual({ active: 2, paused: 0, revoked: 0, all: 2 });
  });

  it("finds an order by its number, with or without #", async () => {
    const { admin, second } = setup();

    for (const search of ["1002", "%231002"]) {
      const list = await listBuyers(admin, query(`status=all&search=${search}`));
      expect(list.buyers.map((row) => row.id)).toEqual([second.grant.id]);
    }
    // The whole number, read as text: no part of one, and no pattern
    for (const search of ["100", "10.2", ".*"]) {
      expect((await listBuyers(admin, query(`status=all&search=${search}`))).buyers).toEqual([]);
    }
  });

  it("lists nothing, and reads no purchases, when the search names no one", async () => {
    const { fake, admin } = setup();
    const reads = countReads(fake);

    const list = await listBuyers(admin, query("search=nobody@example.com"));

    expect(list).toMatchObject({ buyers: [], count: 0, counts: { all: 0 } });
    expect(reads()).toBe(1);
    await expect(searchFilter(admin.backend, "9999")).resolves.toBeNull();
    await expect(searchFilter(admin.backend, undefined)).resolves.toEqual({});
  });

  it("filters by product", async () => {
    const { admin, plugin, third } = setup();

    const list = await listBuyers(admin, query(`status=all&product=${plugin.id}`));

    expect(list.buyers.map((row) => row.id)).toEqual([third.grant.id]);
    expect(list.counts.all).toBe(1);
  });

  it("pages 25 at a time", async () => {
    const { fake, admin, ebook } = setup();
    for (let i = 0; i < 30; i++) {
      fake.seed(PATHS.grants, { order_id: objectId(), item_id: objectId(), product_id: ebook.id, status: "active", date_created: `2025-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z` });
    }

    const second = await listBuyers(admin, query("page=2"));

    expect(second).toMatchObject({ count: 32, page: 2, pages: 2 });
    expect(second.buyers).toHaveLength(7);
    // A purchase whose order can't be read still shows
    expect(second.buyers[0]).toMatchObject({ order_number: null, name: null, product: "Product", status: "active" });
    // Past the last page, as when its only purchase was revoked: the last page
    expect(await listBuyers(admin, query("page=3"))).toEqual(second);
  });

  // The orders' carts are the seventh, read in the same round as the orders, accounts and files
  it("takes seven reads at most", async () => {
    const { fake, admin } = setup();
    const reads = countReads(fake);

    await listBuyers(admin, query("status=all"));

    expect(reads()).toBeLessThanOrEqual(7);
  });
});

describe("listDownloads", () => {
  function withEvents() {
    const made = setup();
    const event = (purchase: typeof made.first, values: Record<string, unknown>) =>
      made.fake.seed(PATHS.events, { grant_id: purchase.grant.id, order_id: purchase.order.id, deliverable_id: made.pdf.id, deliverable_name: "PDF", place: "email_page", retry: false, ...values });
    const older = event(made.first, { date_created: "2026-02-01T00:00:00.000Z" });
    const newer = event(made.second, { date_created: "2026-02-02T00:00:00.000Z", place: "account", retry: true });
    return { ...made, older, newer };
  }

  it("lists downloads newest first, with their order's number", async () => {
    const { admin, older, newer, first, second } = withEvents();

    const list = await listDownloads(admin, query());

    expect(list).toMatchObject({ count: 2, page: 1, pages: 1 });
    expect(list.downloads).toEqual([
      { id: newer.id, date: "2026-02-02T00:00:00.000Z", file: "PDF", order_id: second.order.id, order_number: "1002", place: "account", retry: true },
      { id: older.id, date: "2026-02-01T00:00:00.000Z", file: "PDF", order_id: first.order.id, order_number: "1001", place: "email_page", retry: false },
    ]);
  });

  it("filters by order number", async () => {
    const { admin, older } = withEvents();

    expect((await listDownloads(admin, query("search=%231001"))).downloads.map((row) => row.id)).toEqual([older.id]);
    expect(await listDownloads(admin, query("search=9999"))).toMatchObject({ downloads: [], count: 0 });
    expect(await listDownloads(admin, query("search=%231001&page=2"))).toMatchObject({ downloads: [{ id: older.id }], page: 1 });
  });
});

describe("buyerDetail", () => {
  it("shows each file's downloads used and left", async () => {
    const { admin, first, pdf, epub } = setup();

    const detail = await buyerDetail(admin, first.grant.id);

    expect(detail.row).toMatchObject({ id: first.grant.id, name: "Maya Okafor", order_number: "1001", product: "Photo Course", status: "active" });
    expect(detail.files).toEqual([
      { id: pdf.id, name: "PDF", used: 3, left: 0 },
      { id: epub.id, name: "EPUB", used: 1, left: 2 },
    ]);
    expect(detail.keys).toEqual([]);
  });

  it("shows license keys with their devices", async () => {
    const { admin, third } = setup();

    const detail = await buyerDetail(admin, third.grant.id);

    expect(detail.files).toEqual([]);
    expect(detail.keys).toEqual([{ key: "KEY-1", status: "active", tier: null, expires: null, limit: 2, devices: [{ id: "shop.example.com", name: "Shop" }] }]);
  });

  it("answers 404 for a purchase that isn't there, and 400 for a bad id", async () => {
    const { admin } = setup();

    await expect(buyerDetail(admin, objectId())).rejects.toMatchObject({ status: 404 });
    await expect(buyerDetail(admin, "../orders")).rejects.toMatchObject({ status: 400 });
  });
});

describe("buyerAction", () => {
  it("revokes and restores access together with license keys", async () => {
    const { fake, admin, third, key } = setup();

    const revoked = await buyerAction(admin, third.grant.id, { action: "revoke_access" });
    expect(revoked.message).toBe("Access and license keys revoked.");
    expect(revoked.buyer.row.status).toBe("revoked");
    expect(revoked.buyer.keys[0].status).toBe("revoked");
    expect(fake.find(PATHS.grants, third.grant.id)).toMatchObject({ status: "revoked", reason: "admin" });
    expect(fake.find(PATHS.keys, key.id)!.status).toBe("revoked");
    expect(fake.find("/orders", third.order.id)!.$app[APP_ID].access_status).toBe("revoked");

    const restored = await buyerAction(admin, third.grant.id, { action: "restore_access" });
    expect(restored.message).toBe("Access and license keys restored.");
    expect(fake.find(PATHS.grants, third.grant.id)).toMatchObject({ status: "active", reason: null });
    expect(fake.find(PATHS.keys, key.id)!.status).toBe("assigned");
    expect(fake.find("/orders", third.order.id)!.$app[APP_ID].access_status).toBe("granted");
  });

  it("resets one file's count and leaves the others", async () => {
    const { fake, admin, first, pdf, epub } = setup();

    const done = await buyerAction(admin, first.grant.id, { action: "reset_file", file_id: pdf.id });

    expect(fake.find(PATHS.grants, first.grant.id)!.download_counts).toEqual({ [pdf.id]: 0, [epub.id]: 1 });
    expect(done.buyer.files[0]).toMatchObject({ used: 0, left: 3 });
    expect(done.buyer.row.downloads).toBe(1);
    await expect(buyerAction(admin, first.grant.id, { action: "reset_file", file_id: "x.y" })).rejects.toMatchObject({ status: 400 });
  });

  it("resets every count", async () => {
    const { fake, admin, first } = setup();

    await expect(buyerAction(admin, first.grant.id, { action: "reset_counts" })).resolves.toMatchObject({ message: "Download counts reset." });

    expect(fake.find(PATHS.grants, first.grant.id)!.download_counts).toEqual({});
  });

  it("extends expired access from today", async () => {
    const { fake, admin, third } = setup();

    const done = await buyerAction(admin, third.grant.id, { action: "extend_access", days: 10 });

    const expires = new Date(fake.find(PATHS.grants, third.grant.id)!.date_expires).getTime();
    expect(done.message).toBe("Access extended by 10 days.");
    expect(done.buyer.row.status).toBe("active");
    expect(expires).toBeGreaterThan(Date.now() + 9 * 86_400_000);
    expect(expires).toBeLessThan(Date.now() + 11 * 86_400_000);
  });

  it("rejects a nonsense number of days", async () => {
    const { admin, third } = setup();

    for (const days of ["lots", 0, 1.5, 4000]) {
      await expect(buyerAction(admin, third.grant.id, { action: "extend_access", days })).rejects.toMatchObject({ status: 400 });
    }
  });

  it("replaces the downloads link, so the old one stops working", async () => {
    const { fake, admin, first } = setup();

    const done = await buyerAction(admin, first.grant.id, { action: "replace_link" });

    const token = fake.find(PATHS.grants, first.grant.id)!.access_token;
    const access = fake.find("/orders", first.order.id)!.$app[APP_ID];
    expect(token).toBeTruthy();
    expect(token).not.toBe(first.token);
    expect(access.access_token).toBe(token);
    expect(access.downloads_url).toContain(`order=${first.order.id}&token=${token}`);
    expect(done.message).toBe("New downloads link made. The old link no longer works.");
    expect(fake.notifications).toHaveLength(0);
  });

  it("emails the new link when asked", async () => {
    const { fake, admin, first } = setup();

    const done = await buyerAction(admin, first.grant.id, { action: "replace_link", email: true });

    const token = fake.find(PATHS.grants, first.grant.id)!.access_token;
    expect(done.message).toBe("New downloads link emailed to the buyer. The old link no longer works.");
    expect(done.buyer.notified).toBeTruthy();
    expect(fake.notifications).toHaveLength(1);
    expect(fake.notifications[0]).toMatchObject({ path: `/orders/${first.order.id}`, id: `app_${APP_OBJECT_ID}.downloads-ready` });
    expect(fake.notifications[0].data!.downloads_url).toContain(token);
  });

  it("doesn't email a new link while access is revoked", async () => {
    const { fake, admin, second } = setup();

    const done = await buyerAction(admin, second.grant.id, { action: "replace_link", email: true });

    expect(done.message).toBe("New downloads link made. The old link no longer works.");
    expect(fake.find(PATHS.grants, second.grant.id)!.access_token).toBeTruthy();
    expect(fake.notifications).toHaveLength(0);
  });

  it("emails the downloads again, but not while access is revoked", async () => {
    const { fake, admin, first, second } = setup();

    await expect(buyerAction(admin, first.grant.id, { action: "resend_email" })).resolves.toMatchObject({ message: "Downloads email sent." });
    expect(fake.notifications.map((note) => note.id)).toEqual([`app_${APP_OBJECT_ID}.downloads-ready`]);

    await expect(buyerAction(admin, second.grant.id, { action: "resend_email" })).rejects.toMatchObject({ status: 400 });
    expect(fake.notifications).toHaveLength(1);
  });

  it("removes a device from a license key", async () => {
    const { fake, admin, third, key } = setup();

    const done = await buyerAction(admin, third.grant.id, { action: "remove_device", key: "KEY-1", device: "https://www.shop.example.com/" });

    expect(done.message).toBe("Device removed.");
    expect(done.buyer.keys[0].devices).toEqual([]);
    expect(fake.find(PATHS.keys, key.id)).toMatchObject({ activations: [], activation_count: 0 });
  });

  it("only touches keys of the purchase it was asked about", async () => {
    const { admin, first } = setup();

    await expect(buyerAction(admin, first.grant.id, { action: "remove_device", key: "KEY-1", device: "shop.example.com" })).rejects.toMatchObject({ status: 404 });
  });

  it("rejects an action it doesn't know", async () => {
    const { admin, first } = setup();

    await expect(buyerAction(admin, first.grant.id, { action: "delete_everything" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("the Guest badge", () => {
  // Swell marks an order `guest` when its account has a password, even when the shopper checked out signed in; the
  // order's cart says whether they were
  it("isn't shown for a guest-marked order whose checkout was signed in, in the list and the panel", async () => {
    const { fake, admin, second } = setup();
    fake.seed("/carts", { order_id: second.order.id, account_logged_in: true });

    const list = await listBuyers(admin, query("status=revoked"));
    expect(list.buyers[0]).toMatchObject({ id: second.grant.id, guest: false });
    expect((await buyerDetail(admin, second.grant.id)).row.guest).toBe(false);
  });

  it("is shown for a guest checkout, in the list and the panel", async () => {
    const { fake, admin, second } = setup();
    fake.seed("/carts", { order_id: second.order.id, account_logged_in: false });

    expect((await listBuyers(admin, query("status=revoked"))).buyers[0].guest).toBe(true);
    expect((await buyerDetail(admin, second.grant.id)).row.guest).toBe(true);
  });
});
