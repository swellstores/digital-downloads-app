import { isRetry, isSafeLink } from "./access";
import { openBucket, presignDownload, type StorageSettings } from "./s3";
import { getSettings } from "./settings";
import type { Deliverable, Grant } from "./types";

/**
 * Where a download goes: an uploaded file's signed link (5 minutes unless
 * `seconds` says otherwise; `inline` opens it in the browser instead of
 * saving it), or a link's own https URL. Null when it isn't set up correctly.
 */
export async function destinationFor(
  req: SwellRequest,
  deliverable: Deliverable,
  options: { seconds?: number; inline?: boolean; storage?: StorageSettings } = {},
): Promise<string | null> {
  if (deliverable.source === "bucket") {
    // A caller that already read the settings passes its storage, saving a read
    const bucket = openBucket(options.storage ?? (await getSettings(req)).storage);

    if (!bucket || !deliverable.object_key) {
      return null;
    }

    return presignDownload(bucket, deliverable.object_key, deliverable.filename || deliverable.name, options.seconds, options.inline);
  }

  return isSafeLink(deliverable.url) ? deliverable.url : null;
}

export type DownloadPlace = "email_page" | "account" | "confirmation" | "update";

/**
 * Counts a download against the grant's limit, unless the buyer downloaded the
 * same file in the last 30 minutes (a failed or interrupted download tried
 * again), and logs it. No IP is logged: functions get no address they can trust.
 */
export async function countDownload(
  req: SwellRequest,
  grant: Grant,
  deliverable: Deliverable,
  place: DownloadPlace,
  now = new Date(),
): Promise<void> {
  const retry = isRetry(grant, deliverable.id, now);

  // The log isn't needed to send the file. It is written alongside the count, and finished after responding
  req.context.waitUntil(
    req.swell
      .post(`/apps/${req.appId}/download-events`, {
        grant_id: grant.id,
        order_id: grant.order_id,
        product_id: grant.product_id,
        deliverable_id: deliverable.id,
        deliverable_name: deliverable.name,
        place,
        retry: Boolean(retry),
        user_agent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
      })
      .catch((err: unknown) => console.error("Could not log download", err)),
  );

  await req.swell.put(`/apps/${req.appId}/grants/${grant.id}`, {
    ...(retry ? {} : { $inc: { [`download_counts.${deliverable.id}`]: 1 } }),
    $set: { [`last_downloads.${deliverable.id}`]: now.toISOString() },
    date_last_download: now.toISOString(),
  });
}
