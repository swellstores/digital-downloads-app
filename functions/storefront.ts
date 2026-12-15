import { consentUntil, deliverablesForVariant, downloadDenial } from "./lib/access";
import { loadCatalog } from "./lib/catalog";
import { countDownload } from "./lib/delivery";
import { isUniqueViolation } from "./lib/errors";
import { formInput } from "./lib/http";
import { getOrder, grantOrder, grantsPath, listGrants, recordConsent } from "./lib/grants";
import { buildLibrary } from "./lib/library";
import { findKey, normalizeInstance, removeActivation } from "./lib/licenses";
import { orderOfCheckout, orderPage, orderPageOpen } from "./lib/order-page";
import { getSettings, type AppSettings, type DeliverySettings } from "./lib/settings";
import { signedInOrders } from "./lib/signed-in";
import { makeLinkToken } from "./lib/signing";
import { consentLocale, consentWords, denialText, localeOf, readText, type StorefrontText } from "./lib/storefront-text";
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

type ActionResult = {
  message?: { text: string; tone: "info" | "success" | "error" };
  redirect?: string;
  reload?: boolean;
  errors?: Record<string, string>;
};

/** The app's settings with the Storefront text in the shopper's language (Wave sends it with each call). */
type Words = { settings: AppSettings; text: StorefrontText; locale: string | undefined };

export async function post(req: SwellRequest) {
  const body = formInput(req.body);
  const input = body.input && typeof body.input === "object" ? body.input : {};
  const accountId = req.session?.account_id ?? null;
  const locale = localeOf(typeof body.locale === "string" ? body.locale : null);

  if (body.kind === "data" && body.id === "downloads") {
    if (!accountId) {
      return null;
    }

    // On an order's account page Wave names the order by its id (once it read it for this shopper)
    const page = body.page && typeof body.page === "object" ? body.page : {};
    const onOrder = page.type === "account" && page.view === "order";

    return buildLibrary(req, accountId, {
      orderId: onOrder ? (isObjectId(page.order_id) ? page.order_id : "none") : null,
      orderNumber: typeof page.order_number === "string" ? page.order_number : null,
      locale,
    });
  }

  if (body.kind === "data" && body.id === "order") {
    return orderData(req, body.page?.params?.checkout, locale);
  }

  if (body.kind !== "action") {
    throw new SwellError("Unknown request", { status: 400 });
  }

  const settings = await getSettings(req, locale);
  const words: Words = { settings, text: readText(settings.raw, locale), locale };

  switch (body.id) {
    case "download":
    case "view":
      return download(req, words, accountId, input, body.id === "view");
    case "order_download":
    case "order_view":
      return orderDownload(req, words, input, body.id === "order_view");
    case "agree":
      return agree(req, words, accountId, input);
    case "order_agree":
      return orderAgree(req, words, input);
    case "remove_device":
      return removeDevice(req, words, accountId, input);
    case "resend_email":
      return resendEmail(req, words, accountId, input);
    case "find_downloads":
      return findDownloads(req, words, input);
    default:
      throw new SwellError("Unknown action", { status: 400 });
  }
}

/**
 * The thank-you page's primary source. Wave puts the answer into the page for the downloads block, so it carries the
 * words too (the block needs no second call for them), and the page's title in the shopper's language.
 */
async function orderData(req: SwellRequest, checkout: unknown, locale: string | undefined) {
  const answer = await orderPage(req, checkout, locale);

  if ("status" in answer) {
    return answer;
  }

  const text = readText((await getSettings(req, locale)).raw, locale);
  return { ...answer, text, seo: { title: text.title } };
}

function error(text: string): ActionResult {
  return { message: { text, tone: "error" } };
}

/** The account's own order, placed while signed in to it (not as a guest, and not brought over from another platform), else null. */
async function ownOrder(req: SwellRequest, accountId: string, orderId: string): Promise<Order | null> {
  const order: (Order & { guest?: boolean; migrated?: boolean }) | null = await getOrder(req, orderId);
  return order && order.account_id === accountId && (await signedInOrders(req, [order])).has(order.id) ? order : null;
}

async function download(
  req: SwellRequest,
  { settings, text }: Words,
  accountId: string | null,
  input: Record<string, any>,
  view: boolean,
): Promise<ActionResult> {
  if (!accountId) {
    return error(text.sign_in);
  }

  if (!isObjectId(input.grant) || !isObjectId(input.file)) {
    return error(text.msg_download_not_found);
  }

  const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${input.grant}`);

  if (!grant || grant.account_id !== accountId) {
    return error(text.msg_download_not_found);
  }

  // The order and the product's files, read together
  const [order, catalog] = await Promise.all([ownOrder(req, accountId, grant.order_id), loadCatalog(req, [grant.product_id])]);

  if (!order) {
    return error(text.msg_download_not_found);
  }

  return sendFile(req, grant, order, catalog, input.file, { accountId, view, place: "account", delivery: settings.delivery, text });
}

/** Checks one file of a grant, counts the download and answers with a one-time ticket to it. */
async function sendFile(
  req: SwellRequest,
  grant: Grant,
  order: Order,
  catalog: Awaited<ReturnType<typeof loadCatalog>>,
  fileId: string,
  options: { accountId: string | null; view: boolean; place: "account" | "confirmation"; delivery: DeliverySettings; text: StorefrontText },
): Promise<ActionResult> {
  const { text } = options;

  if (consentUntil(options.delivery, grant, order)) {
    return error(text.msg_consent_needed);
  }

  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find(
    (candidate) => candidate.id === fileId,
  );

  if (!deliverable) {
    return error(text.page_missing);
  }

  const denial = downloadDenial(grant, order, deliverable.id);

  if (denial) {
    return error(denialText(text, denial));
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

/** Download or View on the thank-you page: the checkout id stands for the buyer, for as long as that page is open. */
async function orderDownload(req: SwellRequest, { settings, text }: Words, input: Record<string, any>, view: boolean): Promise<ActionResult> {
  const { order } = await orderOfCheckout(req, input.checkout);

  if (!order || !orderPageOpen(order)) {
    return error(text.order_closed);
  }

  if (!isObjectId(input.grant) || !isObjectId(input.file)) {
    return error(text.msg_download_not_found);
  }

  const grant: Grant | null = await req.swell.get(`${grantsPath(req)}/${input.grant}`);

  if (!grant || grant.order_id !== order.id) {
    return error(text.msg_download_not_found);
  }

  const catalog = await loadCatalog(req, [grant.product_id]);

  return sendFile(req, grant, order, catalog, input.file, {
    accountId: null,
    view,
    place: "confirmation",
    delivery: settings.delivery,
    text,
  });
}

const agreed = (text: StorefrontText): ActionResult => ({ message: { text: text.page_agreed, tone: "success" }, reload: true });

/** The agreement as the block showed it: its words, and their language (the store's default for its own words). */
async function consentShown(req: SwellRequest, { settings, text, locale }: Words) {
  const storeLocale = async () => ((await req.swell.get("/:details")) as { locale?: string } | null)?.locale ?? null;

  return { words: consentWords(text), locale: await consentLocale(settings.raw, locale, storeLocale) };
}

/**
 * "Agree and show my downloads": the buyer of an order from the EU, the EEA or the UK asks for immediate access
 * and accepts that this ends their 14-day right to cancel. Kept on each of the order's purchases, with where.
 */
async function agree(req: SwellRequest, words: Words, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  const { text } = words;

  if (!accountId) {
    return error(text.sign_in);
  }

  const number = typeof input.order === "string" ? input.order.slice(0, 40) : "";
  const page: Page<Order & { guest?: boolean; migrated?: boolean }> | null = number
    ? await req.swell.get("/orders", { where: { number, account_id: accountId }, limit: 1 })
    : null;
  const order = page?.results?.[0];

  // Only an order placed while signed in to this account, as everywhere else here
  if (!order || !(await signedInOrders(req, [order])).has(order.id)) {
    return error(text.msg_order_not_found);
  }

  await recordConsent(req, order.id, "account", await consentShown(req, words));

  return agreed(text);
}

async function orderAgree(req: SwellRequest, words: Words, input: Record<string, any>): Promise<ActionResult> {
  const { order } = await orderOfCheckout(req, input.checkout);

  if (!order || !orderPageOpen(order)) {
    return error(words.text.order_closed);
  }

  await recordConsent(req, order.id, "confirmation", await consentShown(req, words));

  return agreed(words.text);
}

async function removeDevice(req: SwellRequest, { text }: Words, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  if (!accountId) {
    return error(text.sign_in);
  }

  const key = typeof input.key === "string" ? await findKey(req, input.key) : null;
  const grant: Grant | null = key?.grant_id ? await req.swell.get(`${grantsPath(req)}/${key.grant_id}`) : null;
  const order = grant && grant.account_id === accountId ? await ownOrder(req, accountId, grant.order_id) : null;

  if (!key || !order || typeof input.device !== "string") {
    return error(text.msg_device_not_found);
  }

  await removeActivation(req, key, normalizeInstance(input.device));

  return { message: { text: text.msg_device_removed, tone: "success" }, reload: true };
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

async function resendEmail(req: SwellRequest, { text }: Words, accountId: string | null, input: Record<string, any>): Promise<ActionResult> {
  if (!accountId) {
    return error(text.sign_in);
  }

  const number = typeof input.order === "string" ? input.order.slice(0, 40) : "";
  const page: Page<Order> | null = number
    ? await req.swell.get("/orders", { where: { number, account_id: accountId }, limit: 1 })
    : null;
  const order = page?.results?.[0];

  if (!order) {
    return error(text.msg_order_not_found);
  }

  // Guest orders too: the email goes to the order's own address
  if (await claimWindow(req, `order:${order.id}:${Math.floor(Date.now() / RESEND_WINDOW_MS)}`)) {
    await grantOrder(req, order, { notify: "always" });
  }

  return { message: { text: text.msg_email_sent, tone: "success" } };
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
async function findDownloads(req: SwellRequest, { text }: Words, input: Record<string, any>): Promise<ActionResult> {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return { errors: { email: text.find_invalid } };
  }

  req.context.waitUntil(
    sendForEmail(req, email).catch((err: unknown) => console.error("Could not send downloads by email", err)),
  );

  return { message: { text: text.find_sent, tone: "info" } };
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
