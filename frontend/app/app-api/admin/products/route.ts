import { adminRoute } from "@/lib/admin";
import { searchProducts } from "@/lib/files";
import { handle, json } from "@/lib/swell";

// Products for a picker: ?search= by name or SKU, the most recently changed without it
export const GET = (request: Request) =>
  handle(async () => {
    const { backend } = await adminRoute(request);
    const search = new URL(request.url).searchParams.get("search")?.trim().slice(0, 100) ?? "";
    return json({ products: await searchProducts(backend, search) });
  });
