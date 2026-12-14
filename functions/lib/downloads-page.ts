import { consentUntil, deliverablesForVariant, downloadDenial } from "./access";
import { loadCatalog } from "./catalog";
import { countDownload, destinationFor } from "./delivery";
import { accessToken, describeGrants, getOrder, listGrants, recordConsent } from "./grants";
import { denialText, renderDownloadsPage, renderMessagePage, type PageLook } from "./html";
import { getSettings, type AppSettings } from "./settings";
import { storeLook, type StoreLook } from "./store-look";
import { browserLocale, localeOf, readText, translated } from "./storefront-text";
import { isObjectId, safeEqual } from "./tokens";
import type { Grant, Order } from "./types";

/**
 * The buyer's downloads page for one order, opened with the link from their
 * email. Shared by the app's function route and its storefront route (the same
 * page on the store's own domain). The answer is a page or a redirect; each
 * caller turns it into its own kind of response.
 */
export type PageAnswer =
  | { kind: "html"; status: number; html: string }
  | { kind: "redirect"; location: string };

const page = (html: string, status = 200): PageAnswer => ({ kind: "html", status, html });

/** The app's settings and how the store looks, read together. */
type Setup = { settings: AppSettings; store: StoreLook };

const readSetup = (req: SwellRequest): Promise<Setup> =>
  Promise.all([getSettings(req), storeLook(req)]).then(([settings, store]) => ({ settings, store }));

/**
 * The page's words: the Storefront text in the language the buyer shopped in, else the one their browser asks for,
 * when the store has a translation for it; else the store's own words, in its default language, or ours, in English.
 */
function lookFor(req: SwellRequest, { settings, store }: Setup, order?: Order | null): PageLook {
  const asked = localeOf(order?.display_locale) ?? browserLocale(req.headers?.get("accept-language"));
  const own = localeOf(store.locale);
  const text = readText(settings.raw, asked);
  const lang = translated(settings.raw, asked) ? asked : Object.keys(settings.raw.text ?? {}).length ? own : "en";

  return { text, locale: asked ?? own, lang, store };
}

const INVALID = (look: PageLook) => page(renderMessagePage(look.text.page_invalid, look.text.page_invalid_text, look), 404);

/** The order and its grants when the token is the order's downloads link token, else null. */
async function authorize(req: SwellRequest, input: Record<string, any>): Promise<{ order: Order; grants: Grant[] } | null> {
  const { order: orderId, token } = input;

  if (!isObjectId(orderId) || typeof token !== "string" || token.length < 16) {
    return null;
  }

  // All the order's grants in the one read: the page lists them next
  const [order, grants] = await Promise.all([getOrder(req, orderId), listGrants(req, { order_id: orderId })]);
  const expected = accessToken(req, order, grants);

  return order && expected && safeEqual(token, expected) ? { order, grants } : null;
}

async function orderPage(
  req: SwellRequest,
  setup: Setup,
  order: Order,
  grants: Grant[],
  token: string,
  options: { notice?: string; ok?: boolean; status?: number } = {},
) {
  const items = await describeGrants(req, grants, new Map([[order.id, order]]), undefined, setup.settings.delivery);
  const look = lookFor(req, setup, order);

  return page(
    renderDownloadsPage({ orderId: order.id, token, orderNumber: order.number, items, notice: options.notice ?? null, noticeOk: options.ok, look }),
    options.status ?? 200,
  );
}

/** Opening the page. Viewing never counts as a download. */
export async function viewDownloads(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  const [found, setup] = await Promise.all([authorize(req, input), readSetup(req)]);

  return found ? orderPage(req, setup, found.order, found.grants, input.token) : INVALID(lookFor(req, setup));
}

/**
 * A Download or Open button. Only button posts count, so link scanners that
 * open the emailed link can't use up a buyer's downloads.
 */
export async function pressDownload(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  // The form names the product, so its files and the store's bucket are read alongside the order instead of after
  // it. Nothing is trusted from that: the grant must be for this product, or they are read again.
  const [found, early, setup] = await Promise.all([
    authorize(req, input),
    isObjectId(input.product) ? loadCatalog(req, [input.product]) : null,
    readSetup(req),
  ]);

  if (!found) {
    return INVALID(lookFor(req, setup));
  }

  const { settings } = setup;
  const { order, grants } = found;
  const token = input.token;
  const { text } = lookFor(req, setup, order);
  const again = (notice: string, status: number) => orderPage(req, setup, order, grants, token, { notice, status });

  // "Agree and show my downloads"
  if (input.agree) {
    await recordConsent(req, order.id, "email_page", grants);
    return orderPage(req, setup, order, grants, token, { notice: text.page_agreed, ok: true });
  }

  const grant = grants.find((candidate) => candidate.id === input.grant);

  if (!grant || !isObjectId(input.deliverable)) {
    return again(text.page_missing, 404);
  }

  const catalog = early?.has(grant.product_id) ? early : await loadCatalog(req, [grant.product_id]);
  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find(
    (candidate) => candidate.id === input.deliverable,
  );

  if (!deliverable) {
    return again(text.page_missing, 404);
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return again(denialText(text, denial), 403);
  }

  if (consentUntil(settings.delivery, grant, order)) {
    return again(text.status_consent, 403);
  }

  const destination = await destinationFor(req, deliverable, { storage: settings.storage });

  if (!destination) {
    return again(text.page_broken, 503);
  }

  await countDownload(req, grant, deliverable, "email_page");

  return { kind: "redirect", location: destination };
}
