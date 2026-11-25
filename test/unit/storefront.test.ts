import { describe, expect, it } from "vitest";
import { post as storefront } from "../../functions/storefront";
import { APP_ID, createFakeSwell, objectId } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedProduct } from "../helpers/fixtures";

function setup(orderValues: Record<string, any> = {}) {
  const fake = createFakeSwell({ settings: {} });
  const { product, deliverables } = seedProduct(fake, {
    app: { license_enabled: true, instructions: "Unzip into your Presets folder." },
    deliverables: [
      { name: "Presets", source: "bucket", object_key: "p/presets.zip", filename: "presets.zip", size: 1200 },
      { name: "Guide", url: "https://example.com/guide" },
    ],
  });
  const { order, grant, token } = seedGrantedOrder(fake, product.id, { order: { guest: false, ...orderValues }, grant: { download_limit: 2 } });
  fake.seed(PATHS.keys, {
    key: "KEY-ABC",
    product_id: product.id,
    source: "generated",
    status: "assigned",
    grant_id: grant.id,
    account_id: order.account_id,
    activation_limit: 2,
    activations: [{ instance_id: "laptop", name: "MacBook" }],
  });

  return { fake, product, deliverables, order, grant, token };
}

function call(fake: ReturnType<typeof createFakeSwell>, accountId: string | null, body: Record<string, any>) {
  return storefront(request(fake, { data: { bridge: 1, ...body }, session: accountId ? { account_id: accountId } : {} }));
}

describe("storefront data", () => {
  it("lists the account's purchases with files, keys and instructions, and nothing that opens a file", async () => {
    const { fake, order, grant, token } = setup();

    const library = (await call(fake, order.account_id, { kind: "data", id: "downloads" })) as any;

    expect(library.products).toMatchObject([
      {
        name: "Photo Course",
        status: "active",
        instructions: "Unzip into your Presets folder.",
        files: [
          { name: "Presets", grant_id: grant.id, kind: "file", type: "ZIP", size: 1200, downloads_left: 2 },
          { name: "Guide", kind: "link", type: null },
        ],
        keys: [{ key: "KEY-ABC", activations_used: 1, devices: [{ instance_id: "laptop", name: "MacBook" }] }],
      },
    ]);

    const text = JSON.stringify(library);
    expect(text).not.toContain(token);
    expect(text).not.toContain("presets.zip\"");
    expect(text).not.toContain("example.com/guide");
  });

  it("never shows a guest order's files or keys in an account, only its number", async () => {
    const { fake, order } = setup({ guest: true });

    expect(await call(fake, order.account_id, { kind: "data", id: "downloads" })).toMatchObject({
      products: [],
      guest_orders: [{ number: "1001" }],
    });
  });

  it("returns nothing for a signed-out shopper", async () => {
    expect(await call(setup().fake, null, { kind: "data", id: "downloads" })).toBeNull();
  });
});

describe("storefront actions", () => {
  it("counts a download once, sends a one-time ticket, and doesn't count a retry", async () => {
    const { fake, order, grant, deliverables } = setup();

    const first = (await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: deliverables[0].id } })) as any;
    expect(first.redirect).toMatch(new RegExp(`^/\\.swell/apps/${APP_ID}/file\\?t=`));
    expect(fake.find(PATHS.grants, grant.id)!.download_counts[deliverables[0].id]).toBe(1);

    await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: deliverables[0].id } });
    expect(fake.find(PATHS.grants, grant.id)!.download_counts[deliverables[0].id]).toBe(1);
    expect(fake.all(PATHS.events).map((event) => event.retry)).toEqual([false, true]);
  });

  it("refuses another account's download and a used-up one", async () => {
    const { fake, order, grant, deliverables } = setup();

    expect(await call(fake, objectId(), { kind: "action", id: "download", input: { grant: grant.id, file: deliverables[0].id } })).toMatchObject({
      message: { tone: "error", text: "That download wasn't found." },
    });

    fake.find(PATHS.grants, grant.id)!.download_counts = { [deliverables[0].id]: 2 };
    expect(await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: deliverables[0].id } })).toMatchObject({
      message: { tone: "error", text: "You've used all the downloads for this item." },
    });
  });

  it("lets the buyer remove a device, but not someone else", async () => {
    const { fake, order } = setup();

    expect(await call(fake, objectId(), { kind: "action", id: "remove_device", input: { key: "KEY-ABC", device: "laptop" } })).toMatchObject({
      message: { tone: "error" },
    });
    expect(await call(fake, order.account_id, { kind: "action", id: "remove_device", input: { key: "KEY-ABC", device: "laptop" } })).toMatchObject({
      reload: true,
    });
    expect(fake.all(PATHS.keys)[0].activations).toEqual([]);
  });

  it("answers the guest lookup the same way whether or not the email bought anything, and asks for a real address", async () => {
    const { fake } = setup();

    const known = await call(fake, null, { kind: "action", id: "find_downloads", input: { email: "nobody@example.com" } });
    const unknown = await call(fake, null, { kind: "action", id: "find_downloads", input: { email: "someone@example.com" } });
    expect(known).toEqual(unknown);
    expect(await call(fake, null, { kind: "action", id: "find_downloads", input: { email: "nope" } })).toMatchObject({ errors: { email: expect.any(String) } });
  });
});
