import { deliveryLines, getOrder, grantsPath, linesRemoved, listGrants } from "./lib/grants";
import { setKeysStatus } from "./lib/licenses";

export const config: SwellConfig = {
  description: "Remove one line's downloads and keys when that line is canceled or returned, leaving the rest of the order alone",
  model: {
    events: ["order.updated"],
  },
};

/**
 * A partial refund names no line, but canceling or returning a line does:
 * Swell raises the line's quantity_canceled or quantity_returned. When nothing
 * of a line is left, its access ends; its bundle's products end with it.
 */
export default async function (req: SwellRequest) {
  const changed = req.data.$event?.data ?? {};

  // Only updates that touch the order's lines
  if (!("items" in changed)) {
    return;
  }

  const order = await getOrder(req, req.data.id);

  if (!order) {
    return;
  }

  const ended = new Set(
    (order.items ?? []).filter((item) => (item.quantity ?? 0) > 0 && linesRemoved(item) >= item.quantity).map((item) => item.id),
  );

  if (ended.size === 0) {
    return;
  }

  const endedLines = deliveryLines(order).filter((line) => ended.has(line.id) || (line.bundle_line_id && ended.has(line.bundle_line_id)));
  const lineIds = new Set(endedLines.map((line) => line.id));
  const grants = (await listGrants(req, { order_id: order.id })).filter(
    (grant) => lineIds.has(grant.item_id) && grant.status !== "revoked",
  );

  await Promise.all(
    grants.map((grant) => req.swell.put(`${grantsPath(req)}/${grant.id}`, { status: "revoked", reason: "returned" })),
  );
  await setKeysStatus(req, grants.map((grant) => grant.id), "assigned", "revoked");
}
