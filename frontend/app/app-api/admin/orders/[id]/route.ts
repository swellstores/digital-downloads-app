import { adminRoute } from "@/lib/admin";
import { orderSummary } from "@/lib/summary";
import { handle, json } from "@/lib/swell";

// An order's digital items, for the Digital delivery tab on the dashboard's order page: access, files and keys
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => json(await orderSummary(await adminRoute(request), (await params).id)));
