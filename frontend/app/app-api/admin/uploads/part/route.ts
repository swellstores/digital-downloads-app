import { adminRoute } from "@/lib/admin";
import { relayPart } from "@/lib/files";
import { handle, json } from "@/lib/swell";

// One part of a file, sent as the raw request body and passed on to the bucket
export const PUT = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await relayPart(admin, new URL(request.url).searchParams, await request.arrayBuffer()));
  });
