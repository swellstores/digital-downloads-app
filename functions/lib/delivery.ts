import { isSafeLink } from "./access";
import { openBucket, presignDownload } from "./s3";
import { getSettings } from "./settings";
import type { Deliverable } from "./types";

/**
 * Where a download goes: an uploaded file's signed link (5 minutes unless
 * `seconds` says otherwise), or a link's own https URL. Null when it isn't set
 * up correctly.
 */
export async function destinationFor(
  req: SwellRequest,
  deliverable: Deliverable,
  seconds?: number,
): Promise<string | null> {
  if (deliverable.source === "bucket") {
    const bucket = openBucket((await getSettings(req)).storage);

    if (!bucket || !deliverable.object_key) {
      return null;
    }

    return presignDownload(bucket, deliverable.object_key, deliverable.filename || deliverable.name, seconds);
  }

  return isSafeLink(deliverable.url) ? deliverable.url : null;
}
