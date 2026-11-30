import { adminRoute } from "@/lib/admin";
import { emailBuyers, removeFile, updateFile } from "@/lib/files";
import { fail, handle, json, readJson } from "@/lib/swell";

// One file: {action: "update", ...fields}, {action: "delete"} or {action: "email_buyers", product_id, message?, reset_counts?}
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const { id } = await params;
    const body = await readJson<Record<string, any>>(request);
    switch (body.action) {
      case "update":
        return json({ file: await updateFile(admin, id, body) });
      case "delete":
        await removeFile(admin, id);
        return json({ deleted: true });
      case "email_buyers":
        await emailBuyers(admin, body.product_id, body);
        return json({ queued: true });
      default:
        return fail("Unknown action");
    }
  });
