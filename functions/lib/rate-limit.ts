import { isUniqueViolation } from "./errors";
import type { Page } from "./types";

/**
 * Failure counts per minute in an app collection. Functions get no
 * trustworthy client IP, so limits are store-wide and count only failures:
 * a guess that misses costs the guesser a write, a working key costs nothing.
 */

function path(req: Pick<SwellRequest, "appId">) {
  return `/apps/${req.appId}/rate-limits`;
}

/** Adds one to this minute's count for `name` and returns the new count. */
export async function countFailure(req: SwellRequest, name: string, now = Date.now()): Promise<number> {
  const bucket = `${name}:${Math.floor(now / 60_000)}`;

  try {
    await req.swell.post(path(req), { bucket, count: 1 });
    return 1;
  } catch (err) {
    if (!isUniqueViolation(err, "bucket")) {
      throw err;
    }
  }

  const page: Page<{ id: string; count?: number }> | null = await req.swell.get(path(req), { where: { bucket }, limit: 1 });
  const record = page?.results?.[0];

  if (!record) {
    return 1;
  }

  const updated: { count?: number } | null = await req.swell.put(`${path(req)}/${record.id}`, { $inc: { count: 1 } });

  return updated?.count ?? (record.count ?? 0) + 1;
}
