import { adminRoute } from "@/lib/admin";
import { addLink, fileQueryFrom, listFiles } from "@/lib/files";
import { handle, json, readJson } from "@/lib/swell";

// The store's files and links, for the filters in the address
export const GET = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await listFiles(admin, fileQueryFrom(new URL(request.url).searchParams)));
  });

// A new link on a product
export const POST = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await addLink(admin, await readJson(request)));
  });
