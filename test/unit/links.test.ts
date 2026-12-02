import { describe, expect, it } from "vitest";
import grantAccess from "../../functions/grant-access";
import { downloadsBase } from "../../functions/lib/links";
import { APP_ID, APP_OBJECT_ID, createFakeSwell } from "../helpers/fake-swell";
import { request, seedOrder, seedProduct } from "../helpers/fixtures";

// The emailed downloads link opens on the storefront the order was bought in, behind Swell's app proxy, when that
// address can serve it; else on the app's function at the store's swell.store address

function store(storefront?: Record<string, any>) {
  const fake = createFakeSwell({ settings: {} });
  if (storefront) fake.seed("/:storefronts", { id: "PDnNIqSP", slug: "test-store--pdnniqsp", ...storefront });
  return fake;
}

const FUNCTIONS = `https://test-store.swell.store/functions/${APP_OBJECT_ID}`;

describe("where the downloads link opens", () => {
  it("uses the storefront's swell.store address, or its verified domain", async () => {
    expect(await downloadsBase(request(store({})), "PDnNIqSP")).toBe(`https://test-store--pdnniqsp.swell.store/.swell/apps/${APP_ID}`);
    expect(await downloadsBase(request(store({ primary_verified_domain: { name: "Shop.Example.com" } })), "PDnNIqSP")).toBe(
      `https://shop.example.com/.swell/apps/${APP_ID}`,
    );
  });

  it("keeps the function's address when the storefront can't serve the page", async () => {
    for (const storefront of [{ hosting: { password_enabled: true } }, { settings: { proxy: false } }, { slug: "Bad Slug!" }]) {
      expect(await downloadsBase(request(store(storefront)), "PDnNIqSP")).toBe(FUNCTIONS);
    }
    expect(await downloadsBase(request(store({})), "unknown1")).toBe(FUNCTIONS);
    expect(await downloadsBase(request(store({})), null)).toBe(FUNCTIONS);
    expect(await downloadsBase(request(store({})), "../orders")).toBe(FUNCTIONS);
  });

  it("goes into the email of an order placed in a storefront", async () => {
    const fake = store({});
    const { product } = seedProduct(fake, { deliverables: [{ name: "Guide", url: "https://example.com/guide" }] });
    const order = seedOrder(fake, [{ product_id: product.id }], { channel: { type: "online_store", source: "storefront", storefront_id: "PDnNIqSP" } });

    await grantAccess(request(fake, { data: { ...order, $event: { type: "order.paid" } } }));

    expect(fake.notifications[0].data!.downloads_url).toMatch(
      new RegExp(`^https://test-store--pdnniqsp\\.swell\\.store/\\.swell/apps/${APP_ID}/downloads\\?order=${order.id}&token=`),
    );
  });
});
