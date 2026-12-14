import { isObjectId } from "./tokens";

/**
 * Base URL of this app's route functions on the store's swell.store domain.
 *
 * Links in emails can't send an API key, and without one the gateway only finds
 * a function by the installed app's ObjectId, not by its slug. GET
 * /settings/<slug> returns that id.
 */
export async function functionsBaseUrl(
  req: SwellRequest,
  appObjectId?: string | null,
): Promise<string> {
  const storeUrl = (req.store.admin_url || req.store.url || "").replace(/\/admin\/?$/, "");
  const appRef = isObjectId(appObjectId) ? appObjectId : await installedAppId(req);

  return `${storeUrl}/functions/${appRef}`;
}

/**
 * The $notify id of one of this app's emails. Swell finds the email by the installed app's ObjectId on every store;
 * by the slug only where the app was installed under its public id, which a developer's own copy isn't.
 */
export async function notifyId(req: SwellRequest, name: string, appObjectId?: string | null): Promise<string> {
  const appRef = isObjectId(appObjectId) ? appObjectId : await installedAppId(req);

  return isObjectId(appRef) ? `app_${appRef}.${name}` : `${req.appId}.${name}`;
}

async function installedAppId(req: SwellRequest): Promise<string> {
  const settings: { id?: string } | null = await req.swell.get(`/settings/${req.appId}`, {
    fields: "id",
  });

  if (isObjectId(settings?.id)) {
    return settings.id;
  }

  // Worker script names look like prd_<app id>_<function>__<hash>
  const fromScript = req.headers
    .get("Swell-Function-Name")
    ?.match(/^[a-z]+_([0-9a-f]{24})_/i)?.[1];

  return fromScript ?? req.appId ?? "";
}

interface StorefrontRecord {
  slug?: string;
  hosting?: { password_enabled?: boolean } | null;
  settings?: { proxy?: boolean } | null;
  primary_verified_domain?: { name?: string } | null;
}

const SLUG = /^[a-z0-9-]{1,100}$/;
const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Base URL of this app's pages on a storefront's own address: its verified domain, else its swell.store address
 * (which also opens the right environment, so a test order's link works on the test store). The page is the
 * app's frontend behind Swell's app proxy. Null when that address can't serve it: an unknown storefront, one
 * behind a password (every path asks for it), or one that sends its visitors to a site hosted elsewhere.
 */
export async function storefrontAppUrl(req: SwellRequest, storefrontId?: string | null): Promise<string | null> {
  if (typeof storefrontId !== "string" || !/^[A-Za-z0-9]{1,40}$/.test(storefrontId)) {
    return null;
  }

  const storefront: StorefrontRecord | null = await req.swell
    .get(`/:storefronts/${storefrontId}`, {
      fields: "slug,hosting.password_enabled,settings.proxy,primary_verified_domain",
      expand: "primary_verified_domain",
    })
    .catch(() => null);

  if (!storefront?.slug || storefront.hosting?.password_enabled || storefront.settings?.proxy === false) {
    return null;
  }

  const domain = storefront.primary_verified_domain?.name?.toLowerCase();
  // The store's dashboard address names the platform's domain (swell.store, or a local one)
  const platform = req.store.admin_url ? new URL(req.store.admin_url).hostname.split(".").slice(1).join(".") : "swell.store";
  const host = domain && HOST.test(domain) ? domain : SLUG.test(storefront.slug) && HOST.test(platform) ? `${storefront.slug}.${platform}` : null;

  return host ? `https://${host}/.swell/apps/${req.appId}` : null;
}

/**
 * Where an order's emailed downloads link opens: the downloads page on the storefront it was bought in, else
 * the app's function on the store's swell.store address (headless stores, orders from the dashboard or the API).
 * Both answer at <base>/downloads.
 */
export async function downloadsBase(
  req: SwellRequest,
  storefrontId?: string | null,
  appObjectId?: string | null,
): Promise<string> {
  return (await storefrontAppUrl(req, storefrontId)) ?? functionsBaseUrl(req, appObjectId);
}

export function downloadsUrl(base: string, orderId: string, token: string): string {
  return `${base}/downloads?order=${encodeURIComponent(orderId)}&token=${encodeURIComponent(token)}`;
}
