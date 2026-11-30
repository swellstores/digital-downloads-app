import { adminRoute } from "@/lib/admin";
import { countOrders, giveOrdersAccess } from "@/lib/import";
import { handle, json, readJson } from "@/lib/swell";

// How many paid orders include digital products, and how many already have their downloads
export const GET = (request: Request) => handle(async () => json(await countOrders(await adminRoute(request))));

// The next few orders: {after?, email?} → {checked, granted, next}
export const POST = (request: Request) =>
  handle(async () => json(await giveOrdersAccess(await adminRoute(request), await readJson(request))));
