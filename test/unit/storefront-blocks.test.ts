import { readAppBlocks } from "@swell/apps-sdk/blocks";
import { describe, expect, it } from "vitest";
import { libraryAnswer, orderAnswer, textAnswer } from "../../frontend/lib/storefront-blocks";
import { readText, TEXT_DEFAULTS } from "../../functions/lib/storefront-text";
// @ts-expect-error: vite reads the file as text; the test tsconfig has no types for ?raw
import embedSource from "../../frontend/public/embed.js?raw";
import textSettings from "../../settings/text.json";
import manifest from "../../swell.json";
import { createFakeSwell, objectId, type FakeSwell } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedProduct } from "../helpers/fixtures";

const CHECKOUT = "0123456789abcdef0123456789abcdef";
const SECRET_URL = "https://files.example.com/secret-guide";

function setup(orderValues: Record<string, any> = {}, settings: Record<string, any> = {}) {
  const fake = createFakeSwell({ settings });
  const { product, deliverables } = seedProduct(fake, {
    name: "Photo Course",
    app: { license_enabled: true },
    deliverables: [
      { name: "Presets", source: "bucket", object_key: "p/presets.zip", filename: "presets.zip", size: 1200 },
      { name: "Guide", url: SECRET_URL },
    ],
  });
  const { order, grant, token } = seedGrantedOrder(fake, product.id, { order: { guest: false, ...orderValues }, grant: { download_limit: 3 } });
  fake.seed(PATHS.keys, { key: "KEY-ABC", product_id: product.id, source: "generated", status: "assigned", grant_id: grant.id, account_id: order.account_id, activation_limit: 2, activations: [] });
  return { fake, product, deliverables, order, grant, token };
}

// The first product seeded, the one setup() bought
const setupProduct = (fake: FakeSwell) => fake.all("/products")[0].id;

// What a route gets: a request whose settings reads are counted
// Settings reads of either kind: settings(), or a get of the record in the shopper's languages
function counted(fake: FakeSwell) {
  const req = request(fake);
  const read = req.swell.settings.bind(req.swell);
  const get = req.swell.get.bind(req.swell);
  let reads = 0;
  req.swell.settings = (() => {
    reads++;
    return read();
  }) as typeof req.swell.settings;
  req.swell.get = ((url: string, ...rest: any[]) => {
    if (url.startsWith("/settings/")) reads++;
    return (get as any)(url, ...rest);
  }) as typeof req.swell.get;
  return { req, reads: () => reads };
}

describe("GET library", () => {
  it("answers signed_out with the words when nobody is signed in", async () => {
    const { fake } = setup();
    expect(await libraryAnswer(request(fake), null)).toEqual({ status: "signed_out", text: TEXT_DEFAULTS });
  });

  it("lists the account's own purchases, reading the settings once", async () => {
    const { fake, order, grant } = setup();
    const { req, reads } = counted(fake);

    const answer = await libraryAnswer(req, order.account_id, { locale: "en-US" });

    expect(answer).toMatchObject({
      status: "ok",
      value: { products: [{ name: "Photo Course", files: [{ name: "Presets", grant_id: grant.id, downloads_left: 3 }, { name: "Guide", kind: "link" }], keys: [{ key: "KEY-ABC" }] }], guest_orders: [] },
      text: { title: "Your downloads" },
    });
    expect(reads()).toBe(1);
  });

  it("never shows another account's orders", async () => {
    const { fake, order } = setup();
    const other = objectId();
    const { product } = seedProduct(fake, { name: "Someone else's ebook", deliverables: [{ name: "Ebook", url: "https://example.com/ebook" }] });
    seedGrantedOrder(fake, product.id, { order: { number: "2002", account_id: other, guest: false } });

    const ids = async (accountId: string) => ((await libraryAnswer(request(fake), accountId)) as any).value.products.map((p: any) => p.product_id);
    const own = setupProduct(fake);

    expect(await ids(order.account_id)).toEqual([own]);
    expect(await ids(other)).toEqual([product.id]);
    // A grant naming this account on another account's order shows nothing either
    const theirs = fake.all("/orders").find((o) => o.account_id === other)!;
    fake.seed(PATHS.grants, { order_id: theirs.id, item_id: objectId(), account_id: order.account_id, product_id: product.id, status: "active" });
    expect(await ids(order.account_id)).toEqual([own]);
  });

  it("never puts a guest order's files or keys in the library, only its number", async () => {
    const { fake, order } = setup({ guest: true });
    const answer = (await libraryAnswer(request(fake), order.account_id)) as any;

    expect(answer.value).toEqual({ products: [], guest_orders: [{ number: "1001", date: order.date_created }], more: false });
    expect(JSON.stringify(answer)).not.toContain("KEY-ABC");
  });

  it("limits the answer to one order on that order's page", async () => {
    const { fake, order } = setup();
    expect(((await libraryAnswer(request(fake), order.account_id, { order: "1001" })) as any).value.products).toHaveLength(1);
    expect(((await libraryAnswer(request(fake), order.account_id, { order: "9999" })) as any).value).toEqual({ products: [], guest_orders: [], more: false });
  });

  it("answers error with the words when the purchases can't be read", async () => {
    const { fake, order } = setup();
    const req = request(fake);
    const get = req.swell.get.bind(req.swell);
    req.swell.get = ((url: string, query?: any) => (url.includes("grants") ? Promise.reject(new Error("down")) : get(url, query))) as typeof req.swell.get;
    expect(await libraryAnswer(req, order.account_id)).toEqual({ status: "error", text: TEXT_DEFAULTS });
  });
});

describe("GET order", () => {
  function placed(orderValues: Record<string, any> = {}) {
    const made = setup({ guest: true, date_created: new Date().toISOString(), ...orderValues });
    made.fake.seed("/carts", { checkout_id: CHECKOUT, order_id: made.order.id });
    return made;
  }

  it("shows the order's files and keys by its checkout id, reading the settings once", async () => {
    const { fake } = placed();
    const { req, reads } = counted(fake);

    expect(await orderAnswer(req, CHECKOUT, { locale: "en" })).toMatchObject({
      status: "ok",
      value: { state: "ready", order: { number: "1001" }, products: [{ name: "Photo Course", keys: [{ key: "KEY-ABC" }] }] },
      text: { order_ready: "Thanks! Your downloads are ready" },
    });
    expect(reads()).toBe(1);
  });

  it("is not_found for an unknown or malformed checkout id", async () => {
    const { fake } = placed();
    expect(await orderAnswer(request(fake), "f".repeat(32))).toEqual({ status: "not_found" });
    expect(await orderAnswer(request(fake), "../orders")).toEqual({ status: "not_found" });
    expect(await orderAnswer(request(fake), null)).toEqual({ status: "not_found" });
  });

  it("closes a day after the order was placed", async () => {
    const { fake } = placed({ date_created: new Date(Date.now() - 25 * 3600_000).toISOString() });
    expect(await orderAnswer(request(fake), CHECKOUT)).toMatchObject({ status: "ok", value: { state: "closed", order: { number: "1001" }, products: [] } });
  });
});

describe("no file address in any answer", () => {
  it("holds no file URL, storage key or link token", async () => {
    const { fake, order, token } = setup({ date_created: new Date().toISOString() });
    fake.seed("/carts", { checkout_id: CHECKOUT, order_id: order.id });

    for (const answer of [await libraryAnswer(request(fake), order.account_id), await orderAnswer(request(fake), CHECKOUT)]) {
      const json = JSON.stringify(answer);
      expect(json).toContain("Presets");
      expect(json).not.toContain(token);
      expect(json).not.toContain(SECRET_URL);
      expect(json).not.toContain("files.example.com");
      expect(json).not.toContain("p/presets.zip");
      expect(json).not.toMatch(/https?:\/\//);
    }
  });
});

describe("Storefront text", () => {
  const settings = {
    text: { title: "My files", download: "  Get it  ", empty: "   ", left_other: 42 },
    $locale: { fr: { text: { title: "Mes fichiers", order_check: "Vérifier encore" } } },
  };

  it("fills in our words where the merchant left a field empty", () => {
    expect(readText({})).toEqual(TEXT_DEFAULTS);
    expect(readText(settings)).toMatchObject({ title: "My files", download: "Get it", empty: TEXT_DEFAULTS.empty, left_other: TEXT_DEFAULTS.left_other });
  });

  it("uses a translation for the shopper's language, else the merchant's own words", () => {
    expect(readText(settings, "fr")).toMatchObject({ title: "Mes fichiers", order_check: "Vérifier encore", download: "Get it", view: "View" });
    expect(readText(settings, "fr-CA")).toMatchObject({ title: "Mes fichiers" });
    expect(readText(settings, "de")).toMatchObject({ title: "My files", order_check: "Check again" });
  });

  it("sends them with every answer, for the locale asked", async () => {
    const { fake, order } = setup({}, settings);
    expect(((await libraryAnswer(request(fake), order.account_id, { locale: "fr" })) as any).text.title).toBe("Mes fichiers");
    expect(((await libraryAnswer(request(fake), null, { locale: "fr" })) as any).text.title).toBe("Mes fichiers");
    expect(((await textAnswer(request(fake), { locale: "fr" })) as any).text).toMatchObject({ title: "Mes fichiers", find_title: "Find your downloads" });
    // A locale that isn't one is ignored
    expect(((await textAnswer(request(fake), { locale: "fr<script>" })) as any).text.title).toBe("My files");
  });

  it("has a localized settings field for every word, with ours as its placeholder", () => {
    const fields = (textSettings as { fields: Array<{ id: string; placeholder: string; localized: boolean }> }).fields;
    expect(Object.fromEntries(fields.map((f) => [f.id, f.placeholder]))).toEqual(TEXT_DEFAULTS);
    expect(fields.every((f) => f.localized === true)).toBe(true);
  });
});

describe("the storefront blocks", () => {
  it("declares two script blocks a storefront can read", () => {
    const embeds = (manifest as any).storefront.embeds;
    expect(embeds).toMatchObject({ version: 1, script: "frontend://embed.js?v=2", integrity: "auto" });
    // As a host reads it once push has resolved the script and its hash
    const read = readAppBlocks({ ...embeds, app: "digital_downloads", name: "Digital Downloads", script: "https://store--app.swell.store/embed.js?v=2", integrity: undefined });
    expect(read).toMatchObject({ ok: true, app: { blocks: [{ id: "downloads", pages: ["account"], placements: ["section", "inline"], position: { page: "account", section: "account_view" } }, { id: "find_downloads", pages: ["content", "account"] }] } });
  });

  it("names the downloads block as the whole body of its thank-you page", () => {
    const { pages, embeds } = (manifest as any).storefront;
    const order = pages.find((p: any) => p.id === "order");
    expect(order).toMatchObject({ path: "/downloads/order/:checkout", block: "downloads", primary: "order", data: ["order"], index: false });
    // A block page's block must be able to be a section of its own
    expect(embeds.blocks.find((b: any) => b.id === order.block).placements).toContain("section");
  });

  it("builds its markup as text, never as HTML, and posts only to the storefront's action route", () => {
    const source = embedSource as string;
    expect(source).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(source).toContain("'/__site/actions/' + APP + '/'");
    expect(source).toContain("app: APP");
  });
});
