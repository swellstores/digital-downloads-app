import { consentUntil, deliverablesForVariant, downloadDenial } from "./access";
import { loadCatalog } from "./catalog";
import { countDownload, destinationFor } from "./delivery";
import { accessToken, describeGrants, getOrder, listGrants, recordConsent } from "./grants";
import { renderDownloadsPage, renderMessagePage, type PageLook } from "./html";
import { getSettings, type AppSettings } from "./settings";
import { storeLook, type StoreLook } from "./store-look";
import { browserLocale, consentLocale, consentWords, denialText, localeOf, readText, translated } from "./storefront-text";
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
  | { kind: "redirect"; location: string; look: PageLook };

const page = (html: string, status = 200): PageAnswer => ({ kind: "html", status, html });

/** The app's settings, with the Storefront text's translations for `locale`, and how the store looks. */
type Setup = { settings: AppSettings; store: StoreLook; locale?: string };

const browserOf = (req: SwellRequest) => browserLocale(req.headers?.get("accept-language"));

// Read before the order is known, so in the browser's language: the order's language, when another, is read after
const readSetup = (req: SwellRequest, locale = browserOf(req)): Promise<Setup> =>
  Promise.all([getSettings(req, locale), storeLook(req)]).then(([settings, store]) => ({ settings, store, locale }));

/**
 * The page's words: the Storefront text in the language the buyer shopped in, else the one their browser asks for,
 * when the store has a translation for it; else the store's own words, in its default language, or ours, in English.
 */
async function lookFor(req: SwellRequest, setup: Setup, order?: Order | null): Promise<PageLook> {
  const { store } = setup;
  const asked = localeOf(order?.display_locale) ?? setup.locale;
  const own = localeOf(store.locale);
  const raw = asked === setup.locale ? setup.settings.raw : (await getSettings(req, asked)).raw;
  const text = readText(raw, asked);
  const lang = translated(raw, asked) ? asked : Object.keys(raw.text ?? {}).length ? own : "en";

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
  look: PageLook,
  order: Order,
  grants: Grant[],
  token: string,
  options: { notice?: string; ok?: boolean; status?: number } = {},
) {
  const items = await describeGrants(req, grants, new Map([[order.id, order]]), undefined, setup.settings.delivery);

  return page(
    renderDownloadsPage({ orderId: order.id, token, orderNumber: order.number, items, notice: options.notice ?? null, noticeOk: options.ok, look }),
    options.status ?? 200,
  );
}

/** Opening the page. Viewing never counts as a download. */
export async function viewDownloads(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  const [found, setup] = await Promise.all([authorize(req, input), readSetup(req)]);

  if (!found) {
    return INVALID(await lookFor(req, setup));
  }

  return orderPage(req, setup, await lookFor(req, setup, found.order), found.order, found.grants, input.token);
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
    return INVALID(await lookFor(req, setup));
  }

  const { settings } = setup;
  const { order, grants } = found;
  const token = input.token;
  const look = await lookFor(req, setup, order);
  const { text } = look;
  const again = (notice: string, status: number) => orderPage(req, setup, look, order, grants, token, { notice, status });

  // "Agree and show my downloads"
  if (input.agree) {
    const raw = look.locale === setup.locale ? settings.raw : (await getSettings(req, look.locale)).raw;
    const locale = await consentLocale(raw, look.locale, async () => setup.store.locale);
    await recordConsent(req, order.id, "email_page", { locale, words: consentWords(text) }, grants);
    return orderPage(req, setup, look, order, grants, token, { notice: text.page_agreed, ok: true });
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

  return { kind: "redirect", location: destination, look };
}
