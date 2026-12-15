import { describeGrants, listGrants, type ItemView } from "./grants";
import { getSettings, type DeliverySettings } from "./settings";
import { signedInOrders } from "./signed-in";
import { denialText, readText, type StorefrontText } from "./storefront-text";
import type { Grant, Order, Page } from "./types";

/**
 * A signed-in customer's library for storefront themes: each product they
 * bought, once even when bought again, with its files, keys and access. It
 * never holds a file's URL, an order's link token or anything that opens a
 * file by itself: themes post the app's download action with the ids here.
 *
 * Only orders placed while signed in to this account count. Swell lets anyone
 * set a password on a guest account by its email, so a guest order's files
 * and keys are never shown in an account; those orders are listed by number,
 * for "Email me these downloads", which goes to the order's own address.
 */

// Wave reads at most 32 KB; the rest is headroom for JSON overhead
const BYTE_BUDGET = 28 * 1024;
const MAX_GRANTS = 100;
const MAX_DEVICES = 10;

export interface LibraryFile {
  id: string;
  grant_id: string;
  name: string;
  version: string | null;
  kind: "file" | "link";
  type: string | null;
  size: number | null;
  downloads_left: number | null;
  viewable: boolean;
  status: string;
}

export interface LibraryKey {
  key: string;
  status: string;
  tier: string | null;
  date_expires: string | null;
  activation_limit: number | null;
  activations_used: number;
  devices: Array<{ instance_id: string; name: string | null }>;
}

export interface LibraryProduct {
  product_id: string;
  variant_id: string | null;
  name: string;
  variant: string | null;
  status: string;
  status_text: string | null;
  date_expires: string | null;
  /**
   * With status "consent": the buyer must agree to immediate access first (the agree action, with consent_order;
   * on the thank-you page, order_agree). The day it unlocks by itself, and the order to agree for.
   */
  consent_until: string | null;
  consent_order: string | null;
  instructions: string | null;
  orders: Array<{ number: string | null; date: string | null }>;
  files: LibraryFile[];
  keys: LibraryKey[];
}

export interface Library {
  products: LibraryProduct[];
  /** Guest orders of this email, by number: their downloads go by email only */
  guest_orders: Array<{ number: string | null; date: string | null }>;
  more: boolean;
}

const TYPES: Record<string, string> = {
  pdf: "PDF",
  epub: "EPUB",
  mobi: "MOBI",
  zip: "ZIP",
  mp3: "MP3",
  wav: "WAV",
  mp4: "MP4",
  mov: "MOV",
  jpg: "JPG",
  jpeg: "JPG",
  png: "PNG",
  psd: "PSD",
  ai: "AI",
  ttf: "TTF",
  otf: "OTF",
  woff2: "WOFF2",
  dmg: "DMG",
  exe: "EXE",
  xmp: "XMP",
  lrtemplate: "LRTEMPLATE",
};

// Opened in the browser by "View" instead of saved
const VIEWABLE = new Set(["PDF", "JPG", "PNG", "MP3", "MP4", "MOV", "WAV"]);

function fileType(name?: string | null): string | null {
  const extension = name?.split(".").pop()?.toLowerCase();
  return extension ? TYPES[extension] ?? extension.toUpperCase().slice(0, 10) : null;
}

/**
 * A grant's statuses, best first: when a product was bought twice, the
 * active purchase is the one shown.
 */
function rank(item: ItemView): number {
  return item.denial === null ? (item.consent_until ? 1 : 0) : item.denial === "limit" ? 1 : 2;
}

export async function buildLibrary(
  req: SwellRequest,
  accountId: string,
  options: { orderId?: string | null; orderNumber?: string | null; locale?: string } = {},
): Promise<Library> {
  const [grants, settings] = await Promise.all([
    listGrants(req, { account_id: accountId }, MAX_GRANTS, "date_created desc"),
    getSettings(req, options.locale),
  ]);

  if (grants.length === 0) {
    return { products: [], guest_orders: [], more: false };
  }

  const orderIds = [...new Set(grants.map((grant) => grant.order_id))];
  const page: Page<Order & { guest?: boolean; migrated?: boolean }> | null = await req.swell.get("/orders", {
    where: { id: { $in: orderIds } },
    limit: orderIds.length,
    fields: "id,number,date_created,account_id,guest,migrated,canceled,refunded,items,billing,shipping",
  });

  // The order's own account now, not the copy on the grant: an order moved to
  // another account stops showing here
  const orders = new Map(
    (page?.results ?? []).filter((order) => order.account_id === accountId).map((order) => [order.id, order]),
  );

  // Only orders placed while signed in to this account show their files and keys here (signed-in.ts); guest
  // orders, and orders brought over from another platform, are listed by number only
  const signedIn = await signedInOrders(req, [...orders.values()]);
  const isGuest = (order: { id: string }) => !signedIn.has(order.id);

  // One order's page: that order only, named by its id (Wave) or its number
  const inScope = (order: Order) =>
    (!options.orderId || order.id === options.orderId) && (!options.orderNumber || order.number === options.orderNumber);

  const guestOrders = [...orders.values()]
    .filter(isGuest)
    .filter(inScope)
    .map((order) => ({ number: order.number ?? null, date: order.date_created ?? null }));

  const shown = grants.filter((grant: Grant) => {
    const order = orders.get(grant.order_id);
    return order && !isGuest(order) && inScope(order);
  });

  const items = await describeGrants(req, shown, orders, undefined, settings.delivery);

  return { ...groupProducts(items, orders, readText(settings.raw, options.locale)), guest_orders: guestOrders.slice(0, 20) };
}

/**
 * One order's downloads, for the thank-you page a buyer lands on right after
 * paying. Whoever holds that page's address is taken to be the buyer, signed
 * in or not, so a guest order's files and keys show here too; the caller
 * decides how long that lasts.
 */
export async function buildOrderProducts(
  req: SwellRequest,
  order: Order,
  delivery: DeliverySettings,
  text: StorefrontText,
): Promise<Pick<Library, "products" | "more">> {
  const orders = new Map([[order.id, order]]);
  const grants = await listGrants(req, { order_id: order.id });

  return groupProducts(await describeGrants(req, grants, orders, undefined, delivery), orders, text);
}

/** Each product once, however many times it was bought, as much as fits. */
function groupProducts(items: ItemView[], orders: Map<string, Order>, text: StorefrontText): Pick<Library, "products" | "more"> {
  const byProduct = new Map<string, ItemView[]>();

  for (const item of items) {
    const key = `${item.grant.product_id}|${item.grant.variant_id ?? ""}`;
    byProduct.set(key, [...(byProduct.get(key) ?? []), item]);
  }

  const products: LibraryProduct[] = [];
  let bytes = 0;
  let more = false;

  for (const group of byProduct.values()) {
    const best = [...group].sort((a, b) => rank(a) - rank(b))[0];
    const product = describeProduct(best, group, orders, text);
    const size = JSON.stringify(product).length;

    if (bytes + size > BYTE_BUDGET) {
      more = true;
      break;
    }

    bytes += size;
    products.push(product);
  }

  return { products, more };
}

function describeProduct(best: ItemView, group: ItemView[], orders: Map<string, Order>, text: StorefrontText): LibraryProduct {
  const grant = best.grant;
  const deliverables = best.deliverables;

  return {
    product_id: grant.product_id,
    variant_id: grant.variant_id ?? null,
    name: best.product_name,
    variant: best.variant_name,
    status: best.denial ?? (best.consent_until ? "consent" : "active"),
    status_text: best.denial ? denialText(text, best.denial) : null,
    date_expires: grant.date_expires ?? null,
    consent_until: best.denial ? null : best.consent_until,
    consent_order: best.denial || !best.consent_until ? null : orders.get(grant.order_id)?.number ?? null,
    instructions: best.instructions ?? null,
    orders: group.map((item) => {
      const order = orders.get(item.grant.order_id);
      return { number: order?.number ?? null, date: order?.date_created ?? null };
    }),
    files: best.denial && best.denial !== "limit"
      ? []
      : deliverables.map((deliverable) => {
          const type = deliverable.source === "bucket" ? fileType(deliverable.filename ?? deliverable.name) : null;
          return {
            id: deliverable.id,
            grant_id: grant.id,
            name: deliverable.name,
            version: deliverable.version,
            kind: deliverable.source === "bucket" ? "file" : "link",
            type,
            size: deliverable.size ?? null,
            downloads_left: deliverable.downloads_left,
            viewable: Boolean(type && VIEWABLE.has(type)),
            // Named while the buyer hasn't agreed yet, but not downloadable
            status: deliverable.denial ?? (best.consent_until ? "consent" : "active"),
          };
        }),
    // Every purchase's keys: buying again may have added one
    keys: best.denial && best.denial !== "limit"
      ? []
      : group.flatMap((item) =>
          item.license_keys.map((key) => ({
            key: key.key,
            status: key.status,
            tier: key.tier ?? null,
            date_expires: key.date_expires,
            activation_limit: key.activation_limit,
            activations_used: key.activations_used,
            devices: (key.devices ?? []).slice(0, MAX_DEVICES),
          })),
        ),
  };
}
