import { adminRoute } from "@/lib/admin";
import { matchFiles } from "@/lib/files";
import { fail, handle, json, readJson } from "@/lib/swell";

// Which product each file name is for, when many files are uploaded at once
export const POST = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const { filenames } = await readJson<{ filenames?: unknown }>(request);
    if (!Array.isArray(filenames) || !filenames.length) fail("Send the file names");
    return json({ matches: await matchFiles(admin, filenames as string[]) });
  });
