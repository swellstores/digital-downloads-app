import {
  DENIAL_MESSAGES,
  deliverablesForVariant,
  downloadDenial,
} from "./lib/access";
import { loadCatalog } from "./lib/catalog";
import { accessToken, describeOrder, getOrder, grantsPath, listGrants } from "./lib/grants";
import { htmlResponse, renderDownloadsPage, renderMessagePage } from "./lib/html";
import { formInput } from "./lib/http";
import { countDownload, destinationFor } from "./lib/delivery";
import { isObjectId, safeEqual } from "./lib/tokens";
import type { Deliverable, Grant, Order } from "./lib/types";

export const config: SwellConfig = {
  description: "Buyer downloads page: lists an order's files, links and keys, and redirects each download after checking access",
  route: {
    methods: ["get", "post"],
    public: true,
    cache: { timeout: 0 },
  },
};

/** Opening the page from the email link. Viewing never counts as a download. */
export async function get(req: SwellRequest) {
  const order = await authorize(req, req.data);

  if (!order) {
    return invalidLink();
  }

  return renderPage(req, order, req.data.token);
}

/**
 * A Download/Open button. Only button posts count, so link scanners that
 * prefetch the emailed link can't use up a buyer's downloads. The gateway drops
 * query parameters when there's a body, so the form sends everything.
 */
export async function post(req: SwellRequest) {
  const input = formInput(req.body);

  // Read together to save a round trip; the grant is only used once the token checks out
  const [order, grant]: [Order | null, Grant | null] = await Promise.all([
    authorize(req, input),
    isObjectId(input.grant) ? req.swell.get(`${grantsPath(req)}/${input.grant}`) : null,
  ]);

  if (!order) {
    return invalidLink();
  }

  const token = input.token;

  if (!grant || grant.order_id !== order.id || !isObjectId(input.deliverable)) {
    return renderPage(req, order, token, "That download wasn't found.", 404);
  }

  const catalog = await loadCatalog(req, [grant.product_id]);
  const deliverable = deliverablesForVariant(
    catalog.get(grant.product_id)?.config.deliverables ?? [],
    grant.variant_id,
  ).find((candidate) => candidate.id === input.deliverable);

  if (!deliverable) {
    return renderPage(req, order, token, "That download is no longer available.", 404);
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return renderPage(req, order, token, DENIAL_MESSAGES[denial], 403);
  }

  const destination = await destinationFor(req, deliverable);

  if (!destination) {
    return renderPage(
      req,
      order,
      token,
      "This download isn't set up correctly. Please contact the store.",
      503,
    );
  }

  await countDownload(req, grant, deliverable, "email_page");

  return new SwellResponse(undefined, {
    status: 303,
    headers: {
      Location: destination,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function authorize(req: SwellRequest, input: Record<string, any>): Promise<Order | null> {
  const { order: orderId, token } = input;

  if (!isObjectId(orderId) || typeof token !== "string" || token.length < 16) {
    return null;
  }

  const [order, grants] = await Promise.all([
    getOrder(req, orderId),
    listGrants(req, { order_id: orderId }, 1),
  ]);
  const expected = accessToken(req, order, grants);

  return order && expected && safeEqual(token, expected) ? order : null;
}

async function renderPage(
  req: SwellRequest,
  order: Order,
  token: string,
  notice: string | null = null,
  status = 200,
) {
  const items = await describeOrder(req, order);

  return htmlResponse(
    renderDownloadsPage({ orderId: order.id, token, orderNumber: order.number, items, notice }),
    status,
  );
}

function invalidLink() {
  return htmlResponse(
    renderMessagePage(
      "This link isn't valid",
      "Check that you opened the whole link from your email, or ask the store to resend it.",
    ),
    404,
  );
}
