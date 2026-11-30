import { adminRoute } from "@/lib/admin";
import { buyerAction, buyerDetail } from "@/lib/buyers";
import { handle, json, readJson } from "@/lib/swell";

type Params = { params: Promise<{ id: string }> };

// One purchase in full: its files with downloads used and left, and its license keys with their devices
export const GET = (request: Request, { params }: Params) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json({ buyer: await buyerDetail(admin, (await params).id) });
  });

// {action: "resend_email" | "reset_counts" | "revoke_access" | "restore_access"}, {action: "reset_file", file_id},
// {action: "extend_access", days}, {action: "replace_link", email?} or {action: "remove_device", key, device}
export const POST = (request: Request, { params }: Params) =>
  handle(async () => {
    const admin = await adminRoute(request);
    return json(await buyerAction(admin, (await params).id, await readJson<Record<string, any>>(request)));
  });
