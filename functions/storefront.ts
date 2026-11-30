import { CONSENT_NEEDED, consentUntil, deliverablesForVariant, downloadDenial, DENIAL_MESSAGES, isDigital } from "./lib/access";
import { loadCatalog } from "./lib/catalog";
import { countDownload } from "./lib/delivery";
import { isUniqueViolation } from "./lib/errors";
import { formInput } from "./lib/http";
import { deliveryLines, getOrder, grantOrder, grantsPath, listGrants, recordConsent } from "./lib/grants";
import { buildLibrary, buildOrderProducts } from "./lib/library";
import { findKey, normalizeInstance, removeActivation } from "./lib/licenses";
import { getSettings, type DeliverySettings } from "./lib/settings";
import { makeLinkToken } from "./lib/signing";
import { isObjectId, randomToken } from "./lib/tokens";
import type { Grant, Order, Page } from "./lib/types";

export const config: SwellConfig = {
  description: "Storefront data and actions for themes: the signed-in customer's downloads, and download, remove device and email links",
  route: {
    methods: ["post"],
    public: true,
    cache: { timeout: 0 },
  },
};

/**
 * Called by storefront hosts (Wave) for the data source and actions declared
 * in swell.json `storefront`: a JSON body {bridge: 1, kind, id, input?, page?}.
 * Treat every call as public: anyone can post any body here. Who is signed in
 * comes only from the session; every record is checked against that account.
 */

// A file ticket works once, for this long: enough to follow the redirect
const TICKET_SECONDS = 60;
const RESEND_WINDOW_MS = 10 * 60_000;
const FIND_WINDOW_MS = 15 * 60_000;
const FIND_MAX_ORDERS = 5;
// How long the thank-you page shows an order's files and keys. Its address is all it takes to open it, so after
// this the buyer uses the emailed link or their account.
const ORDER_PAGE_MS = 24 * 3600_000;
const CHECKOUT_ID = /^[a-f0-9]{32}$/;

const FIND_ANSWER =
  "If we found purchases for that email address, we've sent links to it. Check your inbox and spam folder in a few minutes.";

type ActionResult = {
  message?: { text: string; tone: "info" | "success" | "error" };
  redirect?: string;
  reload?: boolean;
  errors?: Record<string, string>;
};

export async function post(req: SwellRequest) {
  const body = formInput(req.body);
  const input = body.input && typeof body.input === "object" ? body.input : {};
  const accountId = req.session?.account_id ?? null;

  if (body.kind === "data" && body.id === "downloads") {
    if (!accountId) {
      return null;
    }

    return buildLibrary(req, accountId, {
      orderNumber: typeof body.page?.order_number === "string" ? body.page.order_number : null,
    });
  }

  if (body.kind === "data" && body.id === "order") {
    return orderPage(req, body.page?.params?.checkout);
  }

  if (body.kind !== "action") {
    throw new SwellError("Unknown request", { status: 400 });
  }

  switch (body.id) {
    case "download":
    case "view":
      return download(req, accountId, input, body.id === "view");
    case "order_download":
    case "order_view":
      return orderDownload(req, input, body.id === "order_view");
    case "agree":
      return agree(req, accountId, input);
    case "order_agree":
      return orderAgree(req, input);
    case "remove_device":
      return removeDevice(req, accountId, input);
    case "resend_email":
      return resendEmail(req, accountId, input);
    case "find_downloads":
      return findDownloads(req, input);
    default:
      throw new SwellError("Unknown action", { status: 400 });
  }
}

function error(text: string): ActionResult {
  return { message: { text, tone: "error" } };
}

/** The account's own order, placed while signed in to it (not as a guest, and not brought over from another platform), else null. */
async function ownOrder(req: SwellRequest, accountId: string, orderId: string): Promise<Order | null> {
  const order: (Order & { guest?: boolean; migrated?: boolean }) | null = await getOrder(req, orderId);
  return order && order.account_id === accountId && !order.guest && !order.migrated ? order : null;
}

async function download(
  req: SwellRequest,
  accountId: string | null,
  input: Record<string, any>,
  view: boolean,
): Promise<ActionResult> {
  if (!accountId) {
    return error("Sign in to download your purchases.");
  }

  if (!isObjectId(input.grant) || !isObjectId(input.file)) {
    return error("That download wasn't found.");
  }

  const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${input.grant}`);

  if (!grant || grant.account_id !== accountId) {
    return error("That download wasn't found.");
  }

  // The order, the product's files and the store's settings, read together
  const [order, catalog, settings] = await Promise.all([
    ownOrder(req, accountId, grant.order_id),
    loadCatalog(req, [grant.product_id]),
    getSettings(req),
  ]);

  if (!order) {
    return error("That download wasn't found.");
  }

  return sendFile(req, grant, order, catalog, input.file, { accountId, view, place: "account", delivery: settings.delivery });
}

/** Checks one file of a grant, counts the download and answers with a one-time ticket to it. */
async function sendFile(
  req: SwellRequest,
  grant: Grant,
  order: Order,
  catalog: Awaited<ReturnType<typeof loadCatalog>>,
  fileId: string,
  options: { accountId: string | null; view: boolean; place: "account" | "confirmation"; delivery: DeliverySettings },
): Promise<ActionResult> {
  if (consentUntil(options.delivery, grant, order)) {
    return error(CONSENT_NEEDED);
  }

  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find(
    (candidate) => candidate.id === fileId,
  );

  if (!deliverable) {
    return error("That download is no longer available.");
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return error(DENIAL_MESSAGES[denial]);
  }

  // Counted and ticketed together
  const [ticket] = await Promise.all([
    makeLinkToken(
      req,
      // The order and product ride along so the file route can read everything it needs at once. A ticket from the
      // account is the signed-in buyer's only; one from the thank-you page names no account.
      {
        g: grant.id,
        d: deliverable.id,
        o: grant.order_id,
        p: grant.product_id,
        ...(options.accountId ? { a: options.accountId } : {}),
        v: options.view ? 1 : 0,
        u: randomToken(12),
      },
      TICKET_SECONDS,
    ),
    countDownload(req, grant, deliverable, options.place),
  ]);

  // The app's own route on the storefront's domain, behind Swell's app proxy:
  // it checks the ticket once and sends the browser to the file
  return { redirect: `/.swell/apps/${req.appId}/file?t=${encodeURIComponent(ticket)}` };
}

/**
 * The order a checkout became. A checkout id is long and random, and Swell's own receipt page opens with nothing
 * else, so it stands for the buyer here too. `cart` says the checkout exists, whether or not it is an order yet.
 */
async function orderOfCheckout(req: SwellRequest, checkout: unknown): Promise<{ cart: boolean; order: Order | null }> {
  if (typeof checkout !== "string" || !CHECKOUT_ID.test(checkout)) {
    return { cart: false, order: null };
  }

  const carts: Page<{ id: string; order_id?: string | null }> | null = await req.swell.get("/carts", {
    where: { checkout_id: checkout },
    limit: 1,
    fields: "id,order_id",
  });
  const cart = carts?.results?.[0];

  return { cart: Boolean(cart), order: cart?.order_id ? await getOrder(req, cart.order_id) : null };
}

function orderPageOpen(order: Order): boolean {
  const placed = order.date_created ? new Date(order.date_created).getTime() : NaN;

  return Number.isFinite(placed) && Date.now() - placed < ORDER_PAGE_MS;
}

/**
 * The thank-you page's data (the app page /downloads/order/<checkout id>): the order's files and keys for a day
 * after it was placed, and what to say when there is nothing to show yet, or any more.
 *   ready             its products, as in the account's library
 *   preparing         paid, access still being written (or the order itself): the page checks again by itself
 *   awaiting_payment  nothing is delivered until the payment arrives; the email follows
 *   closed            the day is over: the emailed link or the account
 *   none              nothing digital in this order
 */
async function orderPage(req: SwellRequest, checkout: unknown) {
  const { cart, order } = await orderOfCheckout(req, checkout);

  if (!cart) {
    return { status: "not_found" };
  }

  if (!order) {
    return { state: "preparing", order: null, products: [], more: false };
  }

  const about = { number: order.number ?? null };

  if (!orderPageOpen(order)) {
    return { state: "closed", order: about, products: [], more: false };
  }

  const library = await buildOrderProducts(req, order, (await getSettings(req)).delivery);

  if (library.products.length > 0) {
    return { state: "ready", order: about, ...library };
  }

  const catalog = await loadCatalog(
    req,
    deliveryLines(order).map((item) => item.product_id),
  );
  const digital = [...catalog.values()].some((entry) => isDigital(entry.config));

  return { state: !digital ? "none" : order.paid ? "preparing" : "awaiting_payment", order: about, products: [], more: false };
}

/** Download or View on the thank-you page: the checkout id stands for the buyer, for as long as that page is open. */
async function orderDownload(req: SwellRequest, input: Record<string, any>, view: boolean): Promise<ActionResult> {
  const { order } = await orderOfCheckout(req, input.checkout);

  if (!order || !orderPageOpen(order)) {
    return error("This page no longer shows downloads. Use the link in your email, or sign in to your account.");
  }

  if (!isObjectId(input.grant) || !isObjectId(input.file)) {
    return error("That download wasn't found.");
  }

  const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${input.grant}`);

  if (!grant || grant.order_id !== order.id) {
    return error("That download wasn't found.");
  }

  const [catalog, settings] = await Promise.all([loadCatalog(req, [grant.product_id]), getSettings(req)]);

  return sendFile(req, grant, order, catalog, input.file, {
    accountId: null,
    view,
    place: "confirmation",
    delivery: settings.delivery,
  });
}

const AGREED: ActionResult = { message: { text: "Thanks. Your downloads are ready.", tone: "success" }, reload: true };

/**
 * "Agree and show my downloads": the buyer of an order from the EU, the EEA or the UK asks for immediate access
 * and accepts that this ends their 14-day right to cancel. Kept on each of the order's purchases, with where.
 */
async function agree(req: SwellRequest, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  if (!accountId) {
    return error("Sign in to see your downloads.");
  }

  const number = typeof input.order === "string" ? input.order.slice(0, 40) : "";
  const page: Page<Order & { guest?: boolean; migrated?: boolean }> | null = number
    ? await req.swell.get("/orders", { where: { number, account_id: accountId }, limit: 1 })
    : null;
  const order = page?.results?.[0];

  // Only an order placed while signed in to this account, as everywhere else here
  if (!order || order.guest || order.migrated) {
    return error("That order wasn't found.");
  }

  await recordConsent(req, order.id, "account");

  return AGREED;
}

async function orderAgree(req: SwellRequest, input: Record<string, any>): Promise<ActionResult> {
  const { order } = await orderOfCheckout(req, input.checkout);

  if (!order || !orderPageOpen(order)) {
    return error("This page no longer shows downloads. Use the link in your email, or sign in to your account.");
  }

  await recordConsent(req, order.id, "confirmation");

  return AGREED;
}

async function removeDevice(req: SwellRequest, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  if (!accountId) {
    return error("Sign in to manage your devices.");
  }

  const key = typeof input.key === "string" ? await findKey(req, input.key) : null;
  const grant: Grant | null = key?.grant_id ? await req.swell.get(`${grantsPath(req)}/${key.grant_id}`) : null;
  const order = grant && grant.account_id === accountId ? await ownOrder(req, accountId, grant.order_id) : null;

  if (!key || !order || typeof input.device !== "string") {
    return error("That device wasn't found.");
  }

  await removeActivation(req, key, normalizeInstance(input.device));

  return { message: { text: "Device removed. You can activate your key somewhere else now.", tone: "success" }, reload: true };
}

/** One record per window, unique, so two requests in the same window can't both send. */
async function claimWindow(req: SwellRequest, bucket: string): Promise<boolean> {
  try {
    await req.swell.post(`/apps/${req.appId}/sends`, { bucket });
    return true;
  } catch (err) {
    if (isUniqueViolation(err, "bucket")) {
      return false;
    }
    throw err;
  }
}

async function resendEmail(req: SwellRequest, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  if (!accountId) {
    return error("Sign in to get your downloads by email.");
  }

  const number = typeof input.order === "string" ? input.order.slice(0, 40) : "";
  const page: Page<Order> | null = number
    ? await req.swell.get("/orders", { where: { number, account_id: accountId }, limit: 1 })
    : null;
  const order = page?.results?.[0];

  if (!order) {
    return error("That order wasn't found.");
  }

  // Guest orders too: the email goes to the order's own address
  if (await claimWindow(req, `order:${order.id}:${Math.floor(Date.now() / RESEND_WINDOW_MS)}`)) {
    await grantOrder(req, order, { notify: "always" });
  }

  return { message: { text: "We've emailed your downloads for this order. Check your inbox in a few minutes.", tone: "success" } };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * "Find your downloads" for guests: always the same answer, whether or not
 * the address has purchases, and the sending happens after answering, so the
 * timing doesn't tell either. Throttled per address (hashed) per window.
 */
async function findDownloads(req: SwellRequest, input: Record<string, any>): Promise<ActionResult> {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return { errors: { email: "Enter the email address you bought with." } };
  }

  req.context.waitUntil(
    sendForEmail(req, email).catch((err: unknown) => console.error("Could not send downloads by email", err)),
  );

  return { message: { text: FIND_ANSWER, tone: "info" } };
}

async function sendForEmail(req: SwellRequest, email: string): Promise<void> {
  const window = Math.floor(Date.now() / FIND_WINDOW_MS);

  if (!(await claimWindow(req, `find:${await sha256(email)}:${window}`))) {
    return;
  }

  const accounts: Page<{ id: string }> | null = await req.swell.get("/accounts", { where: { email }, limit: 1, fields: "id" });
  const accountId = accounts?.results?.[0]?.id;

  if (!accountId) {
    return;
  }

  const grants = await listGrants(req, { account_id: accountId }, 50, "date_created desc");
  const orderIds = [...new Set(grants.map((grant) => grant.order_id))].slice(0, FIND_MAX_ORDERS);

  for (const orderId of orderIds) {
    const order = await getOrder(req, orderId);

    if (order && order.account_id === accountId) {
      await grantOrder(req, order, { notify: "always" });
    }
  }
}
