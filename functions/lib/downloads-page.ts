import { DENIAL_MESSAGES, deliverablesForVariant, downloadDenial } from "./access";
import { loadCatalog } from "./catalog";
import { countDownload, destinationFor } from "./delivery";
import { accessToken, describeOrder, getOrder, grantsPath, listGrants } from "./grants";
import { renderDownloadsPage, renderMessagePage } from "./html";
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

/** The order when the token is its downloads link token, else null. */
async function authorize(req: SwellRequest, input: Record<string, any>): Promise<Order | null> {
  const { order: orderId, token } = input;

  if (!isObjectId(orderId) || typeof token !== "string" || token.length < 16) {
    return null;
  }

  const [order, grants] = await Promise.all([getOrder(req, orderId), listGrants(req, { order_id: orderId }, 1)]);
  const expected = accessToken(req, order, grants);

  return order && expected && safeEqual(token, expected) ? order : null;
}

async function orderPage(req: SwellRequest, order: Order, token: string, notice: string | null = null, status = 200) {
  const items = await describeOrder(req, order);

  return page(renderDownloadsPage({ orderId: order.id, token, orderNumber: order.number, items, notice }), status);
}

/** Opening the page. Viewing never counts as a download. */
export async function viewDownloads(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  const order = await authorize(req, input);

  return order ? orderPage(req, order, input.token) : INVALID();
}

/**
 * A Download or Open button. Only button posts count, so link scanners that
 * open the emailed link can't use up a buyer's downloads.
 */
export async function pressDownload(req: SwellRequest, input: Record<string, any>): Promise<PageAnswer> {
  // Read together to save a round trip; the grant is only used once the token checks out
  const [order, grant]: [Order | null, Grant | null] = await Promise.all([
    authorize(req, input),
    isObjectId(input.grant) ? req.swell.get(`${grantsPath(req)}/${input.grant}`) : null,
  ]);

  if (!order) {
    return INVALID();
  }

  const token = input.token;

  if (!grant || grant.order_id !== order.id || !isObjectId(input.deliverable)) {
    return orderPage(req, order, token, "That download wasn't found.", 404);
  }

  const catalog = await loadCatalog(req, [grant.product_id]);
  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find(
    (candidate) => candidate.id === input.deliverable,
  );

  if (!deliverable) {
    return orderPage(req, order, token, "That download is no longer available.", 404);
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return orderPage(req, order, token, DENIAL_MESSAGES[denial], 403);
  }

  const destination = await destinationFor(req, deliverable);

  if (!destination) {
    return orderPage(req, order, token, "This download isn't set up correctly. Please contact the store.", 503);
  }

  await countDownload(req, grant, deliverable, "email_page");

  return { kind: "redirect", location: destination };
}
