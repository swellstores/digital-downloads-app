import { adminRoute } from "@/lib/admin";
import { startUpload } from "@/lib/files";
import { handle, json, readJson } from "@/lib/swell";

// Starts an upload into the store's bucket: answers the key, the upload's id and the size of the parts to send
export const POST = (request: Request) =>
  handle(async () => json(await startUpload(await adminRoute(request), await readJson(request))));
