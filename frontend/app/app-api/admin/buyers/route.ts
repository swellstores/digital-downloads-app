import { adminRoute } from "@/lib/admin";
import { buyerQueryFrom, listBuyers } from "@/lib/buyers";
import { handle, json } from "@/lib/swell";

// The store's purchases, for the filters in the address: ?status=active|paused|revoked|all&search=&product=&page=
export const GET = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await listBuyers(admin, buyerQueryFrom(new URL(request.url).searchParams)));
  });
