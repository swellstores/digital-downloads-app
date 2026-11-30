import { adminRoute } from "@/lib/admin";
import { abortUpload } from "@/lib/files";
import { handle, json, readJson } from "@/lib/swell";

// Gives up an upload, so its parts don't stay in the bucket
export const POST = (request: Request) =>
  handle(async () => {
    await abortUpload(await adminRoute(request), await readJson(request));
    return json({ aborted: true });
  });
