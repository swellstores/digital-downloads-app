import { libraryAnswer } from "@/lib/storefront-blocks";
import { functionReq, handle, json, storefrontContext } from "@/lib/swell";

// The Your downloads block's data: GET /.swell/apps/digital_downloads/library?locale=<locale>[&order=<number>] on the
// store's own domain. The signed-in customer's own purchases ({status: "ok", value, text}), or {status:
// "signed_out", text} when nobody is signed in. Private to the shopper, never kept.
export function GET(request: Request) {
  return handle(async () => {
    const context = await storefrontContext(request);
    const params = new URL(request.url).searchParams;
    return json(await libraryAnswer(functionReq(context, request), context.accountId ?? null, { locale: params.get("locale"), order: params.get("order") }));
  });
}
