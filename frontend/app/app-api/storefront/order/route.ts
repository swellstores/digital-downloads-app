import { orderAnswer } from "@/lib/storefront-blocks";
import { functionReq, handle, json, storefrontContext } from "@/lib/swell";

// The thank-you view's data: GET /.swell/apps/digital_downloads/order?checkout=<checkout id>&locale=<locale>. The
// order's files and keys for 24 hours after it was placed ({status: "ok", value: {state, order, products, more},
// text}), or {status: "not_found"} for a checkout id that isn't one. Never kept: the state changes within seconds.
export function GET(request: Request) {
  return handle(async () => {
    const context = await storefrontContext(request);
    const params = new URL(request.url).searchParams;
    return json(await orderAnswer(functionReq(context, request), params.get("checkout"), { locale: params.get("locale") }));
  });
}
