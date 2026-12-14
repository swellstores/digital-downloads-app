import { buildLibrary, type Library } from "../../functions/lib/library";
import { orderPage } from "../../functions/lib/order-page";
import { settingsRecord } from "../../functions/lib/settings";
import { localeOf, readText, type StorefrontText } from "../../functions/lib/storefront-text";

// What the app's storefront blocks (frontend/public/embed.js) read through the storefront's app proxy, with the
// words they show in the shopper's language. Each answer is {status, value?, text}: the shape a host gives a block as
// context.data once it reads app data on the server. Nothing here opens a file: a button posts the app's action with
// the ids in it, and the app checks access then.

type Raw = Record<string, any>;

export type LibraryAnswer =
  | { status: "ok"; value: Library; text: StorefrontText }
  | { status: "signed_out" | "error"; text: StorefrontText };

export type OrderAnswer =
  | { status: "ok"; value: Exclude<Awaited<ReturnType<typeof orderPage>>, { status: string }>; text: StorefrontText }
  | { status: "not_found" | "error"; text?: StorefrontText };

// The app's settings, read once for the request and started first: the words come from them, and the library and the
// order page read their delivery settings from the same answer, so they cost no round of their own (each round
// through the gateway is about 0.7 s). The read asks for the shopper's language, so its translations come in the same
// answer. Words fall back to ours when the read fails.
function shareSettings(req: SwellRequest, locale?: string): Promise<Raw> {
  const backend = req.swell;
  const raw = settingsRecord(req, locale).then((value) => (value ?? {}) as Raw);
  req.swell = new Proxy(backend, {
    get(target, key) {
      if (key === "settings") return () => raw;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return raw.catch((error: unknown) => {
    console.error("Settings read failed; using the default words", error);
    return {};
  });
}

/** The signed-in customer's library; with `order` (an order's number, from its account page), that order's part. */
export async function libraryAnswer(
  req: SwellRequest,
  accountId: string | null,
  options: { locale?: string | null; order?: string | null } = {},
): Promise<LibraryAnswer> {
  const locale = localeOf(options.locale);
  const raw = shareSettings(req, locale);

  if (!accountId) {
    return { status: "signed_out", text: readText(await raw, locale) };
  }

  const orderNumber = typeof options.order === "string" && options.order ? options.order.slice(0, 40) : null;
  const [settings, value] = await Promise.all([
    raw,
    buildLibrary(req, accountId, { orderNumber }).catch((error: unknown) => {
      console.error("Could not read the customer's downloads", error);
      return null;
    }),
  ]);
  const text = readText(settings, locale);

  return value ? { status: "ok", value, text } : { status: "error", text };
}

/** The thank-you page's data for a checkout id: anyone holding the page's address sees it, for 24 hours. */
export async function orderAnswer(req: SwellRequest, checkout: unknown, options: { locale?: string | null } = {}): Promise<OrderAnswer> {
  const locale = localeOf(options.locale);
  const raw = shareSettings(req, locale);
  const [settings, value] = await Promise.all([
    raw,
    orderPage(req, checkout).catch((error: unknown) => {
      console.error("Could not read the order's downloads", error);
      return null;
    }),
  ]);
  const text = readText(settings, locale);

  if (!value) return { status: "error", text };
  if ("status" in value) return { status: "not_found" };

  return { status: "ok", value, text };
}

/** The words alone, for the Find your downloads block. The same for every shopper. */
export async function textAnswer(req: SwellRequest, options: { locale?: string | null } = {}): Promise<{ status: "ok"; text: StorefrontText }> {
  const locale = localeOf(options.locale);
  return { status: "ok", text: readText(await shareSettings(req, locale), locale) };
}
