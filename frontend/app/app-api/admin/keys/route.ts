import { adminRoute } from "@/lib/admin";
import { keyQueryFrom, keysPage } from "@/lib/keys";
import { handle, json } from "@/lib/swell";

// The store's license keys for the filters in the address (?status=&product=&search=&page=), with the products that
// use keys
export const GET = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await keysPage(admin, keyQueryFrom(new URL(request.url).searchParams)));
  });
