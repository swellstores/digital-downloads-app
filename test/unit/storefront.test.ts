import { describe, expect, it } from "vitest";
import { post as storefront } from "../../functions/storefront";
import { APP_ID, createFakeSwell, objectId } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedOrder, seedProduct } from "../helpers/fixtures";

function setup(orderValues: Record<string, any> = {}, settings: Record<string, any> = {}) {
  const fake = createFakeSwell({ settings });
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

  it("on an order's account page, lists only the order Wave names", async () => {
    const { fake, order } = setup();
    const onOrder = (page: Record<string, any>) => call(fake, order.account_id, { kind: "data", id: "downloads", page: { type: "account", view: "order", ...page } });

    expect(((await onOrder({ order_id: order.id })) as any).products).toMatchObject([{ name: "Photo Course" }]);
    // Another order of the account's, or one Wave couldn't read for this shopper: nothing
    expect(((await onOrder({ order_id: objectId() })) as any).products).toEqual([]);
    expect(((await onOrder({})) as any).products).toEqual([]);
    // The overview lists everything
    const overview = (await call(fake, order.account_id, { kind: "data", id: "downloads", page: { type: "account", view: "overview" } })) as any;
    expect(overview.products).toHaveLength(1);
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
      message: { tone: "error", text: "No downloads left" },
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

describe("the thank-you page", () => {
  const CHECKOUT = "0123456789abcdef0123456789abcdef";
  const page = (checkout: string) => ({ kind: "data", id: "order", page: { type: "app", id: "order", params: { checkout } } });

  function placed(orderValues: Record<string, any> = {}, settings: Record<string, any> = {}) {
    const made = setup({ guest: true, date_created: new Date().toISOString(), ...orderValues }, settings);
    made.fake.seed("/carts", { checkout_id: CHECKOUT, order_id: made.order.id });
    return made;
  }

  it("shows a guest's files and keys by the checkout id, with nothing that opens a file", async () => {
    const { fake, grant, token } = placed();

    const answer = (await call(fake, null, page(CHECKOUT))) as any;

    expect(answer).toMatchObject({
      state: "ready",
      order: { number: "1001" },
      products: [{ name: "Photo Course", files: [{ name: "Presets", grant_id: grant.id }, { name: "Guide" }], keys: [{ key: "KEY-ABC" }] }],
    });
    expect(JSON.stringify(answer)).not.toContain(token);
    expect(JSON.stringify(answer)).not.toContain("example.com/guide");
  });

  it("carries the block's words and the page's title in the shopper's language", async () => {
    const { fake } = placed({}, { text: { title: "Your files" }, $locale: { es: { text: { title: "Tus descargas" } } } });

    expect(await call(fake, null, { ...page(CHECKOUT), locale: "es" })).toMatchObject({
      state: "ready",
      text: { title: "Tus descargas", order_ready: "Thanks! Your downloads are ready" },
      seo: { title: "Tus descargas" },
    });
    expect(await call(fake, null, page(CHECKOUT))).toMatchObject({ text: { title: "Your files" }, seo: { title: "Your files" } });
  });

  it("is not found for an unknown or malformed checkout id", async () => {
    const { fake } = placed();

    expect(await call(fake, null, page("f".repeat(32)))).toEqual({ status: "not_found" });
    expect(await call(fake, null, page("../orders"))).toEqual({ status: "not_found" });
  });

  it("closes a day after the order was placed", async () => {
    const { fake, grant, deliverables } = placed({ date_created: new Date(Date.now() - 25 * 3600_000).toISOString() });

    expect(await call(fake, null, page(CHECKOUT))).toMatchObject({ state: "closed", order: { number: "1001" }, products: [] });
    expect(
      await call(fake, null, { kind: "action", id: "order_download", input: { checkout: CHECKOUT, grant: grant.id, file: deliverables[0].id } }),
    ).toMatchObject({ message: { tone: "error" } });
  });

  it("says what is happening before there is anything to download", async () => {
    const waiting = createFakeSwell({ settings: {} });
    waiting.seed("/carts", { checkout_id: CHECKOUT });
    expect(await call(waiting, null, page(CHECKOUT))).toMatchObject({ state: "preparing", order: null });

    // A digital order whose access isn't written yet
    for (const [paid, state] of [[true, "preparing"], [false, "awaiting_payment"]] as const) {
      const fake = createFakeSwell({ settings: {} });
      const { product } = seedProduct(fake, { deliverables: [{ name: "Guide", url: "https://example.com/guide" }] });
      const order = seedOrder(fake, [{ product_id: product.id }], { paid, date_created: new Date().toISOString() });
      fake.seed("/carts", { checkout_id: CHECKOUT, order_id: order.id });
      expect(await call(fake, null, page(CHECKOUT))).toMatchObject({ state, products: [] });
    }

    const plain = createFakeSwell({ settings: {} });
    const { product } = seedProduct(plain, {});
    const order = seedOrder(plain, [{ product_id: product.id }], { date_created: new Date().toISOString() });
    plain.seed("/carts", { checkout_id: CHECKOUT, order_id: order.id });
    expect(await call(plain, null, page(CHECKOUT))).toMatchObject({ state: "none" });
  });

  it("downloads with a ticket that names no account, and only this order's files", async () => {
    const { fake, grant, deliverables } = placed();

    const answer = (await call(fake, null, { kind: "action", id: "order_download", input: { checkout: CHECKOUT, grant: grant.id, file: deliverables[0].id } })) as any;
    expect(answer.redirect).toMatch(new RegExp(`^/\\.swell/apps/${APP_ID}/file\\?t=`));
    expect(fake.find(PATHS.grants, grant.id)!.download_counts[deliverables[0].id]).toBe(1);
    expect(fake.all(PATHS.events)[0]).toMatchObject({ place: "confirmation" });

    // Another order's grant, asked for with this checkout id
    const other = seedGrantedOrder(fake, grant.product_id, { order: { number: "1002" } });
    expect(
      await call(fake, null, { kind: "action", id: "order_download", input: { checkout: CHECKOUT, grant: other.grant.id, file: deliverables[0].id } }),
    ).toMatchObject({ message: { tone: "error", text: "That download wasn't found." } });
  });
});

describe("which orders show in the account", () => {
  // Swell marks an order `guest` when its account has a password, even when the shopper checked out signed in; the
  // cart it came from says whether they were
  it("shows a guest-marked order whose own checkout was signed in", async () => {
    const { fake, order } = setup({ guest: true });
    fake.seed("/carts", { order_id: order.id, account_logged_in: true });

    const library = (await call(fake, order.account_id, { kind: "data", id: "downloads" })) as any;
    expect(library.products).toHaveLength(1);
    expect(library.guest_orders).toEqual([]);
  });

  it("keeps a guest checkout's files out of the account, and an imported order's", async () => {
    for (const values of [{ guest: true }, { guest: false, migrated: true }]) {
      const { fake, order } = setup(values);
      fake.seed("/carts", { order_id: order.id, account_logged_in: false });

      expect(await call(fake, order.account_id, { kind: "data", id: "downloads" })).toMatchObject({ products: [], guest_orders: [{ number: "1001" }] });
    }
  });

  it("lets a signed-in checkout's buyer download, and not a guest checkout's", async () => {
    for (const [signedIn, works] of [[true, true], [false, false]] as const) {
      const { fake, order, grant, deliverables } = setup({ guest: true });
      fake.seed("/carts", { order_id: order.id, account_logged_in: signedIn });

      const answer = (await call(fake, order.account_id, { kind: "action", id: "download", input: { grant: grant.id, file: deliverables[0].id } })) as any;
      expect(Boolean(answer.redirect)).toBe(works);
    }
  });
});

describe("messages in the shopper's language", () => {
  it("answers in the Storefront text's translation for the language the storefront sends", async () => {
    const { grant, deliverables } = setup();
    const spanish = createFakeSwell({
      settings: { $locale: { es: { text: { sign_in: "Inicia sesión para ver tus descargas", find_invalid: "Escribe el correo con el que compraste." } } } },
    });

    expect(await call(spanish, null, { kind: "action", id: "download", locale: "es-MX", input: { grant: grant.id, file: deliverables[0].id } })).toMatchObject({
      message: { tone: "error", text: "Inicia sesión para ver tus descargas" },
    });
    expect(await call(spanish, null, { kind: "action", id: "find_downloads", locale: "es", input: { email: "nope" } })).toMatchObject({
      errors: { email: "Escribe el correo con el que compraste." },
    });
    expect(await call(spanish, null, { kind: "action", id: "find_downloads", input: { email: "nope" } })).toMatchObject({
      errors: { email: "Enter the email address you bought with." },
    });
  });
});
