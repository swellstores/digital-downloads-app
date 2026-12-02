import { CONSENT_NEEDED, DENIAL_MESSAGES, consentUntil, deliverablesForVariant, downloadDenial } from "./access";
import { loadCatalog } from "./catalog";
import { countDownload, destinationFor } from "./delivery";
import { accessToken, describeGrants, getOrder, listGrants, recordConsent } from "./grants";
import { renderDownloadsPage, renderMessagePage } from "./html";
import { getSettings, type DeliverySettings } from "./settings";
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

const INVALID = () =>
  page(
    renderMessagePage(
      "This link isn't valid",
      "Check that you opened the whole link from your email, or ask the store to send it again.",
    ),
    404,
  );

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
  order: Order,
  grants: Grant[],
  token: string,
  options: { notice?: string; ok?: boolean; status?: number; delivery?: DeliverySettings } = {},
) {
  const delivery = options.delivery ?? (await getSettings(req)).delivery;
  const items = await describeGrants(req, grants, new Map([[order.id, order]]), undefined, delivery);

  return page(
    renderDownloadsPage({ orderId: order.id, token, orderNumber: order.number, items, notice: options.notice ?? null, noticeOk: options.ok }),
    options.status ?? 200,
  );
}

/** Opening the page. Viewing never counts as a download. */
export async function viewDownloads(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  const found = await authorize(req, input);

  return found ? orderPage(req, found.order, found.grants, input.token) : INVALID();
}

/**
 * A Download or Open button. Only button posts count, so link scanners that
 * open the emailed link can't use up a buyer's downloads.
 */
export async function pressDownload(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  // The form names the product, so its files and the store's bucket are read alongside the order instead of after
  // it. Nothing is trusted from that: the grant must be for this product, or they are read again.
  const [found, early, settings] = await Promise.all([
    authorize(req, input),
    isObjectId(input.product) ? loadCatalog(req, [input.product]) : null,
    getSettings(req),
  ]);

  if (!found) {
    return INVALID();
  }

  const { order, grants } = found;
  const token = input.token;
  const again = (notice: string, status: number) => orderPage(req, order, grants, token, { notice, status, delivery: settings.delivery });

  // "Agree and show my downloads"
  if (input.agree) {
    await recordConsent(req, order.id, "email_page", grants);
    return orderPage(req, order, grants, token, { notice: "Thanks. Your downloads are ready.", ok: true, delivery: settings.delivery });
  }

  const grant = grants.find((candidate) => candidate.id === input.grant);

  if (!grant || !isObjectId(input.deliverable)) {
    return again("That download wasn't found.", 404);
  }

  const catalog = early?.has(grant.product_id) ? early : await loadCatalog(req, [grant.product_id]);
  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find(
    (candidate) => candidate.id === input.deliverable,
  );

  if (!deliverable) {
    return again("That download is no longer available.", 404);
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return again(DENIAL_MESSAGES[denial], 403);
  }

  if (consentUntil(settings.delivery, grant, order)) {
    return again(CONSENT_NEEDED, 403);
  }

  const destination = await destinationFor(req, deliverable, { storage: settings.storage });

  if (!destination) {
    return again("This download isn't set up correctly. Please contact the store.", 503);
  }

  await countDownload(req, grant, deliverable, "email_page");

  return { kind: "redirect", location: destination };
}
