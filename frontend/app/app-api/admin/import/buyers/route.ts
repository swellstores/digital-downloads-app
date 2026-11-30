import { adminRoute } from "@/lib/admin";
import { importBuyers, matchProducts } from "@/lib/import";
import { handle, json, readJson } from "@/lib/swell";

// {action: "match", products: [texts]} → what each is in the store; {action: "run", rows, email?} → one batch imported
export const POST = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const body = await readJson<Record<string, any>>(request, 512_000);
    if (body.action === "match") return json({ matches: await matchProducts(admin, body.products) });
    return json(await importBuyers(admin, body));
  });
