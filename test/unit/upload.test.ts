import { expect, it } from "vitest";
import { uploadFile } from "../../frontend/lib/upload";

it("a file isn't saved when its upload is stopped during the last part", async () => {
  const stop = new AbortController();
  const sent: string[] = [];
  const call = async (path: string) => {
    sent.push(path.split("?")[0]);
    if (path.startsWith("/uploads/part")) stop.abort();
    return { key: "k", upload_id: "u", part_size: 5, etag: "e" };
  };
  await expect(uploadFile(call, new File(["12345"], "a.zip"), { product_id: "p" }, () => {}, stop.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(sent).toEqual(["/uploads", "/uploads/part", "/uploads/abort"]);
});
