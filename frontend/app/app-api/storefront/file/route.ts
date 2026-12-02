import { deliverablesForVariant, grantDenial } from "../../../../../functions/lib/access";
import { loadCatalog } from "../../../../../functions/lib/catalog";
import { destinationFor } from "../../../../../functions/lib/delivery";
import { isUniqueViolation } from "../../../../../functions/lib/errors";
import { getOrder, grantsPath } from "../../../../../functions/lib/grants";
import { renderMessagePage, renderStartingPage } from "../../../../../functions/lib/html";
import { getSettings } from "../../../../../functions/lib/settings";
import { readLinkToken } from "../../../../../functions/lib/signing";
import type { Grant } from "../../../../../functions/lib/types";
import { functionReq, storefrontContext } from "@/lib/swell";

// Where a storefront's Download and View buttons end up: /.swell/apps/digital_downloads/file?t=<ticket> on the
// store's own domain. The app's storefront function already checked access and counted the download, then signed
// the ticket: it names the file, the buyer's account, lasts 60 seconds and works once. This route checks it and
// sends the browser on to the file, so no file address is ever in a page.

// Files over this get a longer link, so a download manager or a phone on a slow connection can finish and resume
const LARGE_BYTES = 500 * 1024 * 1024;
const LARGE_SECONDS = 3600;

const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "Content-Type": "text/html; charset=utf-8" };

const refuse = (status: number, title: string, message: string) => new Response(renderMessagePage(title, message), { status, headers: HEADERS });

// Link checkers ask with HEAD: answering it uses nothing up
export function HEAD() {
  return new Response(null, { status: 200, headers: HEADERS });
}

export async function GET(request: Request) {
  let context;
  try {
    context = await storefrontContext(request);
  } catch {
    return refuse(403, "This link only works from the store", "Go back to the store and choose Download again.");
  }
  const req = functionReq(context, request);
  const claims = await readLinkToken(req, new URL(request.url).searchParams.get("t"));
  const expired = () => refuse(410, "This download link has expired", "Go back to your downloads and choose Download again.");
  if (!claims || typeof claims.g !== "string" || typeof claims.d !== "string" || typeof claims.u !== "string") return expired();
  // The ticket is the signed-in buyer's own: someone else's copy of the address does nothing
  if (claims.a && claims.a !== context.accountId) return expired();

  if (typeof claims.o !== "string" || typeof claims.p !== "string") return expired();

  // One round of reads, with the write that makes the ticket work once only: its id is written uniquely, and a
  // second use finds it taken
  const [taken, grant, order, catalog, settings] = await Promise.all([
    req.swell.post(`/apps/${context.appId}/tickets`, { ticket_id: claims.u }).then(
      () => false,
      (error: unknown) => {
        if (isUniqueViolation(error, "ticket_id")) return true;
        throw error;
      },
    ),
    req.swell.get(`${grantsPath(req)}/${claims.g}`) as Promise<Grant | null>,
    getOrder(req, claims.o),
    loadCatalog(req, [claims.p]),
    getSettings(req),
  ]);
  if (taken) return expired();
  if (!grant || !order || grant.order_id !== order.id || grant.product_id !== claims.p || grantDenial(grant, order)) {
    return refuse(403, "This download isn't available", "Your access to this purchase has ended.");
  }

  const deliverable = deliverablesForVariant(catalog.get(grant.product_id)?.config.deliverables ?? [], grant.variant_id).find((d) => d.id === claims.d);
  const destination = deliverable
    ? await destinationFor(req, deliverable, { seconds: (deliverable.size ?? 0) > LARGE_BYTES ? LARGE_SECONDS : undefined, inline: claims.v === 1, storage: settings.storage })
    : null;
  if (!destination) return refuse(503, "This download isn't set up correctly", "Please contact the store.");

  // A redirect, with a page that goes to the same place for a browser the redirect's address didn't reach
  return new Response(renderStartingPage(destination), { status: 303, headers: { ...HEADERS, Location: destination } });
}
