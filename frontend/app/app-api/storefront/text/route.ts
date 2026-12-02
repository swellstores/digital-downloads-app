import { textAnswer } from "@/lib/storefront-blocks";
import { functionReq, handle, json, storefrontContext } from "@/lib/swell";

// The words alone (Storefront text), for the Find your downloads block: GET
// /.swell/apps/digital_downloads/text?locale=<locale>. The same for every shopper, so browsers may keep it a minute.
export function GET(request: Request) {
  return handle(async () => {
    const context = await storefrontContext(request);
    return json(await textAnswer(functionReq(context, request), { locale: new URL(request.url).searchParams.get("locale") }), 200, "public, max-age=60");
  });
}
