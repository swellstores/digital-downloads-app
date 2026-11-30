import { adminRoute } from "@/lib/admin";
import { importKeys } from "@/lib/keys";
import { handle, json, readJson } from "@/lib/swell";

// Keys to sell for a product: {product_id, variant_id?, keys}, up to 200 keys a request
export const POST = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await importKeys(admin, await readJson(request)));
  });
