import { describe, expect, it } from "vitest";
import { addLink, listFiles, matchFiles, sortFiles, updateFile } from "../../frontend/lib/files";
import { adminFor } from "../helpers/admin";
import { createFakeSwell } from "../helpers/fake-swell";
import { PATHS } from "../helpers/fixtures";

function setup() {
  const fake = createFakeSwell({ settings: {} });
  const presets = fake.seed("/products", { name: "Blue Hour Presets", sku: "BH-PRESETS", slug: "blue-hour-presets", type: "physical", delivery: "shipment" });
  const book = fake.seed("/products", { name: "Field Guide", sku: "FG-1", slug: "field-guide", type: "physical", delivery: "shipment", shipment_weight: 0.4 });
  return { fake, admin: adminFor(fake), presets, book };
}

describe("files admin", () => {
  it("adds a link, and the product stops shipping when it has no weight", async () => {
    const { fake, admin, presets, book } = setup();

    const first = await addLink(admin, { product_id: presets.id, name: "Presets", url: "https://example.com/presets" });
    expect(first).toMatchObject({ now_digital: true, file: { kind: "link", name: "Presets", type: "example.com" } });
    expect(fake.find("/products", presets.id)).toMatchObject({ type: "digital", delivery: null });

    // A product with a shipping weight is meant to ship: a book that comes with its ebook
    expect(await addLink(admin, { product_id: book.id, name: "Ebook", url: "https://example.com/ebook" })).toMatchObject({ now_digital: false });
    expect(fake.find("/products", book.id)).toMatchObject({ type: "physical", delivery: "shipment" });

    await expect(addLink(admin, { product_id: presets.id, name: "Bad", url: "http://example.com" })).rejects.toThrow("https://");
  });

  it("lists files with their product, kind counts and search", async () => {
    const { fake, admin, presets } = setup();
    fake.seed(PATHS.deliverables, { parent_id: presets.id, name: "Presets", source: "bucket", filename: "presets.zip", size: 1024 });
    fake.seed(PATHS.deliverables, { parent_id: presets.id, name: "Guide", source: "link", url: "https://www.notion.so/guide" });

    const all = await listFiles(admin, {});
    expect(all.counts).toEqual({ all: 2, file: 1, link: 1 });
    expect(all.files.find((f) => f.name === "Presets")).toMatchObject({ kind: "file", type: "ZIP", product: { name: "Blue Hour Presets" }, url: null });
    expect(all.files.find((f) => f.name === "Guide")).toMatchObject({ kind: "link", type: "notion.so" });

    expect((await listFiles(admin, { kind: "link" })).files.map((f) => f.name)).toEqual(["Guide"]);
    expect((await listFiles(admin, { search: "pres" })).files.map((f) => f.name)).toEqual(["Presets"]);
    expect(await listFiles(admin, { page: 2 })).toMatchObject({ count: 2, page: 1, files: [{}, {}] });
  });

  it("matches file names to products by SKU, address and name, and offers to replace the same file", async () => {
    const { fake, admin, presets } = setup();
    const old = fake.seed(PATHS.deliverables, { parent_id: presets.id, name: "Presets", source: "bucket", filename: "blue-hour-presets-v2.zip" });

    const matches = await matchFiles(admin, ["blue-hour-presets-v2.zip", "FG-1-audiobook.mp3", "Field Guide.epub", "holiday.zip"]);

    expect(matches.map((m) => [m.product?.name ?? null, m.by])).toEqual([
      ["Blue Hour Presets", "slug"],
      ["Field Guide", "sku"],
      ["Field Guide", "slug"],
      [null, null],
    ]);
    expect(matches[0].replaces).toEqual({ id: old.id, name: "Presets" });
  });

  it("saves edits and the order of a product's files", async () => {
    const { fake, admin, presets } = setup();
    const a = fake.seed(PATHS.deliverables, { parent_id: presets.id, name: "A", source: "link", url: "https://example.com/a" });
    const b = fake.seed(PATHS.deliverables, { parent_id: presets.id, name: "B", source: "link", url: "https://example.com/b" });

    expect(await updateFile(admin, a.id, { name: "A2", version: "1.1", url: "https://example.com/a2" })).toMatchObject({ name: "A2", version: "1.1", url: "https://example.com/a2" });
    await sortFiles(admin, presets.id, [b.id, a.id]);
    expect([fake.find(PATHS.deliverables, b.id)!.sort, fake.find(PATHS.deliverables, a.id)!.sort]).toEqual([0, 1]);
  });
});
