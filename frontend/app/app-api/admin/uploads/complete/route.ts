import { adminRoute } from "@/lib/admin";
import { finishUpload } from "@/lib/files";
import { handle, json, readJson } from "@/lib/swell";

// Puts the parts together and adds the file to its product, or replaces one of its files
export const POST = (request: Request) =>
  handle(async () => json(await finishUpload(await adminRoute(request), await readJson(request))));
