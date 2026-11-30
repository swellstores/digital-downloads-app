import { adminRoute } from "@/lib/admin";
import { deleteKey, removeDevice, restoreKey, revokeKey } from "@/lib/keys";
import { fail, handle, json, readJson } from "@/lib/swell";

// One key: {action: "revoke"}, {action: "restore"}, {action: "remove_device", instance_id} or {action: "delete"}
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const { id } = await params;
    const body = await readJson<Record<string, any>>(request);
    switch (body.action) {
      case "revoke":
        return json(await revokeKey(admin, id));
      case "restore":
        return json(await restoreKey(admin, id));
      case "remove_device":
        return json(await removeDevice(admin, id, body.instance_id));
      case "delete":
        await deleteKey(admin, id);
        return json({ deleted: true });
      default:
        return fail("Unknown action");
    }
  });
