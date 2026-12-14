import { describe, expect, it } from "vitest";
import { get, post } from "../../functions/downloads";
import { createFakeSwell } from "../helpers/fake-swell";
import { PATHS, request, seedGrantedOrder, seedProduct, STORAGE } from "../helpers/fixtures";

const LINK_URL = "https://www.dropbox.com/s/secret-share/presets.zip";

function setup(
  grantValues: Record<string, any> = {},
  orderValues: Record<string, any> = {},
  store: Pick<Parameters<typeof createFakeSwell>[0] & {}, "branding" | "details"> & { text?: Record<string, any> } = {},
) {
  const fake = createFakeSwell({ settings: { storage: STORAGE, ...store.text }, branding: store.branding, details: store.details });
  const { product, deliverables } = seedProduct(fake, {
    deliverables: [
      { name: "Lightroom presets", source: "link", url: LINK_URL, version: "2.1" },
      { name: "Course videos", source: "bucket", object_key: "digital-downloads/p/abc/videos.zip", filename: "Course videos.zip" },
    ],
  });
  const { order, grant, token } = seedGrantedOrder(fake, product.id, { grant: grantValues, order: orderValues });

  return { fake, order, grant, token, link: deliverables[0], file: deliverables[1] };
}

function click(fake: ReturnType<typeof createFakeSwell>, body: Record<string, any> | string) {
  const req = request(fake, { method: "POST", data: typeof body === "string" ? {} : body });
  if (typeof body === "string") {
    req.body = body;
  }
  return post(req) as Promise<Response>;
}

describe("downloads page", () => {
  it("rejects a wrong token without revealing anything", async () => {
    const { fake, order } = setup();
    const response = (await get(request(fake, { method: "GET", data: { order: order.id, token: "wrong-token-but-long-enough" } }))) as Response;

    expect(response.status).toBe(404);
    expect(await response.text()).toContain("This link isn&#39;t valid");
  });

  it("lists the order's downloads without exposing link destinations", async () => {
    const { fake, order, token, link } = setup({ download_limit: 3, download_counts: {} });
    const response = (await get(request(fake, { method: "GET", data: { order: order.id, token } }))) as Response;
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(html).toContain("Downloads for order #1001");
    expect(html).toContain("Lightroom presets");
    expect(html).toContain("Version 2.1");
    expect(html).toContain("3 downloads left");
    expect(html).toContain(`value="${link.id}"`);
    expect(html).not.toContain(LINK_URL);
  });

  it("still opens when another app's order write dropped this app's order fields", async () => {
    const { fake, order, token, grant } = setup();
    fake.find(PATHS.grants, grant.id)!.access_token = token;
    delete fake.find("/orders", order.id)!.$app;

    const response = (await get(request(fake, { method: "GET", data: { order: order.id, token } }))) as Response;

    expect(response.status).toBe(200);
  });

  it("doesn't count page views", async () => {
    const { fake, order, token, grant } = setup({ download_limit: 1 });

    await get(request(fake, { method: "GET", data: { order: order.id, token } }));

    expect(fake.find(PATHS.grants, grant.id)!.download_counts).toBeUndefined();
  });
});

describe("download clicks", () => {
  it("counts, logs and redirects a link", async () => {
    const { fake, order, token, grant, link } = setup();
    const response = await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id });

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(LINK_URL);
    expect(fake.find(PATHS.grants, grant.id)!.download_counts).toEqual({ [link.id]: 1 });
    expect(fake.all(PATHS.events)).toMatchObject([
      { grant_id: grant.id, order_id: order.id, deliverable_id: link.id, deliverable_name: "Lightroom presets" },
    ]);
  });

  it("redirects bucket files to a short-lived presigned URL", async () => {
    const { fake, order, token, grant, file } = setup();
    const response = await click(fake, { order: order.id, token, grant: grant.id, deliverable: file.id });
    const location = new URL(response.headers.get("Location")!);

    expect(response.status).toBe(303);
    expect(location.origin + location.pathname).toBe(
      "https://acct.r2.cloudflarestorage.com/downloads/digital-downloads/p/abc/videos.zip",
    );
    expect(location.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(location.searchParams.get("response-content-disposition")).toContain("Course videos.zip");
  });

  it("accepts a raw form-encoded body", async () => {
    const { fake, order, token, grant, link } = setup();
    const body = new URLSearchParams({ order: order.id, token, grant: grant.id, deliverable: link.id }).toString();

    expect((await click(fake, body)).status).toBe(303);
  });

  it("stops at the download limit", async () => {
    const { fake, order, token, grant, link } = setup({ download_limit: 2 });

    for (let i = 0; i < 2; i++) {
      expect((await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id })).status).toBe(303);
      // An hour later each time, so neither is a retry
      fake.find(PATHS.grants, grant.id)!.last_downloads = { [link.id]: "2020-01-01T00:00:00.000Z" };
    }

    const response = await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id });

    expect(response.status).toBe(403);
    expect(await response.text()).toContain('role="alert">No downloads left');
    expect(fake.find(PATHS.grants, grant.id)!.download_counts[link.id]).toBe(2);
  });

  it("doesn't count downloading the same file again within 30 minutes", async () => {
    const { fake, order, token, grant, link } = setup({ download_limit: 1 });

    expect((await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id })).status).toBe(303);
    expect((await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id })).status).toBe(303);
    expect(fake.find(PATHS.grants, grant.id)!.download_counts[link.id]).toBe(1);
  });

  it.each([
    [{ status: "revoked" }, {}, "Access removed"],
    [{ date_expires: "2020-01-01T00:00:00.000Z" }, {}, "Expired"],
    [{}, { refunded: true }, "Refunded"],
  ])("refuses grant %o on order %o", async (grantValues, orderValues, message) => {
    const { fake, order, token, grant, link } = setup(grantValues, orderValues);
    const response = await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id });

    expect(response.status).toBe(403);
    expect(await response.text()).toContain(`role="alert">${message}`);
    expect(fake.all(PATHS.events)).toHaveLength(0);
  });

  it("won't use another order's grant with this order's token", async () => {
    const { fake, token, order, link } = setup();
    const other = seedGrantedOrder(fake, link.parent_id);
    const response = await click(fake, { order: order.id, token, grant: other.grant.id, deliverable: link.id });

    expect(response.status).toBe(404);
  });

  it("won't redirect to a link that isn't https", async () => {
    const { fake, order, token, grant, link } = setup();
    fake.find(PATHS.deliverables, link.id)!.url = "javascript:alert(1)";

    const response = await click(fake, { order: order.id, token, grant: grant.id, deliverable: link.id });

    expect(response.status).toBe(503);
    expect(response.headers.get("Location")).toBeNull();
  });
});

describe("downloads page language and look", () => {
  const SPANISH = { $locale: { es: { text: { page_title: "Descargas del pedido #{number}", download: "Descargar", left_other: "Te quedan {count} descargas" } } } };

  async function open(fake: ReturnType<typeof createFakeSwell>, order: { id: string }, token: string, headers: Record<string, string> = {}) {
    return (await get(request(fake, { method: "GET", data: { order: order.id, token }, headers }))) as Response;
  }

  it("shows the store's translation for the language the buyer shopped in", async () => {
    const { fake, order, token } = setup({ download_limit: 3, download_counts: {} }, { display_locale: "es-MX" }, { text: SPANISH });
    const html = await (await open(fake, order, token)).text();

    expect(html).toContain('<html lang="es-MX">');
    expect(html).toContain("Descargas del pedido #1001");
    expect(html).toContain(">Descargar<");
    expect(html).toContain("Te quedan 3 descargas");
    // Words the merchant didn't translate stay in the defaults
    expect(html).toContain(">Open<");
  });

  it("prefers the order's language to the browser's", async () => {
    const { fake, order, token } = setup({}, { display_locale: "es-MX" }, { text: SPANISH });
    const html = await (await open(fake, order, token, { "accept-language": "fr-FR" })).text();

    expect(html).toContain("Descargas del pedido #1001");
  });

  it("falls back to the browser's language, then to the store's own words", async () => {
    const { fake, order, token } = setup({}, {}, { text: SPANISH });

    expect(await (await open(fake, order, token, { "accept-language": "es,en;q=0.8" })).text()).toContain("Descargas del pedido #1001");

    const english = await (await open(fake, order, token, { "accept-language": "fr-FR" })).text();
    expect(english).toContain('<html lang="en">');
    expect(english).toContain("Downloads for order #1001");
  });

  it("marks the merchant's own words with the store's language", async () => {
    const { fake, order, token } = setup({}, {}, { text: { text: { page_title: "Bestellung #{number}" } }, details: { locale: "de-DE" } });
    const html = await (await open(fake, order, token)).text();

    expect(html).toContain('<html lang="de-DE">');
    expect(html).toContain("Bestellung #1001");
  });

  it("writes dates for the buyer's language", async () => {
    const { fake, order, token } = setup({ date_expires: "2030-03-05T12:00:00.000Z" }, { display_locale: "es" }, { text: SPANISH });
    const html = await (await open(fake, order, token)).text();

    expect(html).toContain(new Date("2030-03-05T12:00:00.000Z").toLocaleDateString("es", { dateStyle: "medium" }));
  });

  it("shows the store's email logo, name and color", async () => {
    const { fake, order, token } = setup({}, {}, {
      branding: { store_logo: { file: { url: "https://cdn.swell.store/test/logo.png" } }, store_logo_width: 140, store_color: "#ffcc00" },
      details: { name: "Field Notes" },
    });
    const html = await (await open(fake, order, token)).text();

    expect(html).toContain('<header class="brand"><img src="https://cdn.swell.store/test/logo.png" alt="Field Notes" width="140"></header>');
    expect(html).toContain("--accent:#ffcc00;--accent-text:#1d1d1b");
    expect(html).toContain("<title>Downloads for order #1001 · Field Notes</title>");
  });

  it("reads a logo stored as a plain file too", async () => {
    const { fake, order, token } = setup({}, {}, { branding: { store_logo: { url: "https://cdn.swell.store/test/flat.png" } } });

    expect(await (await open(fake, order, token)).text()).toContain('<img src="https://cdn.swell.store/test/flat.png" alt="">');
  });

  it("shows the store's name when it has no logo, and ignores a color that isn't one", async () => {
    const { fake, order, token } = setup({}, {}, { branding: { store_color: "red;}body{display:none" }, details: { name: "Field <Notes>" } });
    const html = await (await open(fake, order, token)).text();

    expect(html).toContain('<header class="brand">Field &lt;Notes&gt;</header>');
    expect(html).not.toContain("display:none");
  });

  it("shows an invalid link in the store's look and the browser's language", async () => {
    const { fake, order } = setup({}, {}, { text: { $locale: { es: { text: { page_invalid: "Este enlace no es válido" } } } }, details: { name: "Field Notes" } });
    const response = await open(fake, order, "wrong-token-but-long-enough", { "accept-language": "es-ES" });
    const html = await response.text();

    expect(response.status).toBe(404);
    expect(html).toContain("Este enlace no es válido");
    expect(html).toContain('<header class="brand">Field Notes</header>');
  });
});


describe("the page a download starts from", () => {
  it("is in the Storefront text, with the words in brackets as the link", async () => {
    const { renderStartingPage } = await import("../../functions/lib/html");
    const { TEXT_DEFAULTS } = await import("../../functions/lib/storefront-text");

    const english = renderStartingPage("https://files.example.com/a?b=1&c=2");
    expect(english).toContain("Your download is starting");
    expect(english).toContain('If nothing happens in a few seconds, <a href="https://files.example.com/a?b=1&amp;c=2" rel="noreferrer">start it here</a>.');

    const spanish = renderStartingPage("https://files.example.com/a", {
      text: { ...TEXT_DEFAULTS, start_title: "Tu descarga está empezando", start_text: "Si no pasa nada, [descárgala aquí]." },
      lang: "es",
    });
    expect(spanish).toContain('lang="es"');
    expect(spanish).toContain('Si no pasa nada, <a href="https://files.example.com/a" rel="noreferrer">descárgala aquí</a>.');
  });
});
