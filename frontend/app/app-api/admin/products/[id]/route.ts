import { adminRoute } from "@/lib/admin";
import { productFiles, sortFiles } from "@/lib/files";
import { fail, handle, json, readJson } from "@/lib/swell";

// A product with its files and links
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => json(await productFiles(await adminRoute(request), (await params).id)));

// {action: "sort", ids}: the order buyers see the product's files in
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const body = await readJson<Record<string, any>>(request);
    if (body.action !== "sort") fail("Unknown action");
    await sortFiles(admin, (await params).id, body.ids);
    return json({ sorted: true });
  });
