import { deliverablesForVariant } from "./lib/access";
import { loadCatalog } from "./lib/catalog";
import { destinationFor } from "./lib/delivery";
import { keysPath, keyStatus, normalizeInstance } from "./lib/licenses";
import { readLinkToken } from "./lib/signing";
import type { LicenseKey } from "./lib/types";

export const config: SwellConfig = {
  description: "Update package links from the license API's update check: checks the key again, then sends the package",
  route: {
    methods: ["get"],
    public: true,
    cache: { timeout: 0 },
  },
};

/**
 * The link from check_update lasts a day, because WordPress fetches it hours
 * later. Fetching it checks the key again, so a key revoked or expired since
 * gets nothing. Updates don't count against download limits.
 */
export async function get(req: SwellRequest) {
  const claims = await readLinkToken(req, req.query?.t ?? req.data?.t);

  if (!claims) {
    return refuse(404, "This update link isn't valid or has expired. Check for updates again.");
  }

  const license: LicenseKey | null = await req.swell.get(`${keysPath(req)}/${claims.k}`);

  if (!license || license.status === "available" || (await keyStatus(req, license)) !== "active") {
    return refuse(403, "This license key can't get updates.");
  }

  if (license.activation_limit && !(license.activations ?? []).some((activation) => normalizeInstance(activation.instance_id) === claims.i)) {
    return refuse(403, "This license key isn't activated here.");
  }

  const catalog = await loadCatalog(req, [license.product_id]);
  const deliverable = deliverablesForVariant(catalog.get(license.product_id)?.config.deliverables ?? [], license.variant_id).find(
    (candidate) => candidate.id === claims.d && candidate.package,
  );
  const destination = deliverable ? await destinationFor(req, deliverable) : null;

  if (!destination) {
    return refuse(404, "This update is no longer available.");
  }

  return new SwellResponse(undefined, {
    status: 303,
    headers: { Location: destination, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

function refuse(status: number, message: string) {
  return new SwellResponse(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
