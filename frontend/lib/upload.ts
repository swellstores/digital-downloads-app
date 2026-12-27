// Uploading a file from the browser into the store's bucket, through the app: start, the file's parts one after
// another, then complete. Import-free, so the admin pages and the dashboard's product field both use it. `call` is
// how each reaches the app's admin routes (the page's own fetch, or the field's fetch with its token).

export type Call = (path: string, init?: { method?: string; body?: BodyInit; json?: unknown }) => Promise<any>;

export interface UploadTarget {
  product_id: string;
  name?: string;
  variant_id?: string | null;
  version?: string | null;
  // An existing file to replace: its buyers get the new version
  replace_id?: string | null;
}

const ATTEMPTS = 3;

// call for a plain fetch: JSON in and out, the route's own message on failure
export function callWith(fetchFn: typeof fetch): Call {
  return async (path, init = {}) => {
    const isJson = init.json !== undefined;
    const res = await fetchFn(`/app-api/admin${path}`, {
      method: init.method ?? (isJson || init.body ? "POST" : "GET"),
      headers: { accept: "application/json", ...(isJson ? { "content-type": "application/json" } : {}) },
      body: isJson ? JSON.stringify(init.json) : init.body,
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || "Something went wrong. Please try again.");
    return data;
  };
}

/**
 * Uploads one file. `onProgress` gets the bytes sent so far. Aborting the signal stops it and removes what was sent.
 * A part that fails is tried again twice before the upload gives up.
 */
export async function uploadFile(call: Call, file: File, target: UploadTarget, onProgress: (sent: number) => void, signal?: AbortSignal) {
  const started = await call("/uploads", { json: { product_id: target.product_id, filename: file.name, content_type: file.type || "application/octet-stream" } });
  const { key, upload_id, part_size } = started as { key: string; upload_id: string; part_size: number };
  const parts: { part_number: number; etag: string }[] = [];
  try {
    const count = Math.max(Math.ceil(file.size / part_size), 1);
    for (let i = 0; i < count; i++) {
      if (signal?.aborted) throw new DOMException("Upload canceled", "AbortError");
      const chunk = file.slice(i * part_size, (i + 1) * part_size);
      const query = new URLSearchParams({ key, upload_id, part_number: String(i + 1) });
      let lastError: unknown;
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
          const { etag } = await call(`/uploads/part?${query}`, { method: "PUT", body: chunk });
          parts.push({ part_number: i + 1, etag });
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (signal?.aborted) break;
          await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        }
      }
      if (lastError) throw lastError;
      onProgress(Math.min((i + 1) * part_size, file.size));
    }
    if (signal?.aborted) throw new DOMException("Upload canceled", "AbortError");
    return await call("/uploads/complete", {
      json: { ...target, key, upload_id, parts, filename: file.name, size: file.size, content_type: file.type || null },
    });
  } catch (error) {
    // Parts already in the bucket would stay there, unseen and paid for
    await call("/uploads/abort", { json: { key, upload_id } }).catch(() => {});
    throw error;
  }
}
