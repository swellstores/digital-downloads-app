import { adminRoute } from "@/lib/admin";
import { customerSummary } from "@/lib/summary";
import { handle, json } from "@/lib/swell";

// What a customer has access to, for the Downloads tab on the dashboard's customer page
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => json(await customerSummary(await adminRoute(request), (await params).id)));
