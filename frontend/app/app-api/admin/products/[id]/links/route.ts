import { adminRoute, dashUrl, requireId } from "@/lib/admin";
import { handle, json } from "@/lib/swell";

// Where the product page's Files field links to: the app's settings (to connect storage) and the product's files in
// the app's own pages. The field runs in a frame that doesn't know the dashboard's address.
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const { context } = await adminRoute(request);
    const id = requireId((await params).id, "product");
    return json({
      settings_url: dashUrl(context, `apps/${context.appId}`),
      manage_url: dashUrl(context, `app/${context.appId}/files?product=${id}`),
    });
  });
