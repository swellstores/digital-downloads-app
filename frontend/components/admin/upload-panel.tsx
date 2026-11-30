"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FileMatch, ProductOption } from "@/lib/types";
import { callWith, uploadFile } from "@/lib/upload";
import { FileTile, fileType, formatSize, plural } from "./bits";
import { Drawer } from "./drawer";
import { K } from "./kit";
import { ProductPicker } from "./product-picker";
import { api, useToast } from "./shell";

interface Item {
  key: string;
  file: File;
  product: ProductOption | null;
  by: FileMatch["by"];
  replaces: FileMatch["replaces"];
  replace: boolean;
  status: "ready" | "uploading" | "done" | "error";
  sent: number;
  error?: string;
}

const BY = { sku: "Matched by SKU", slug: "Matched by its address", name: "Matched by name" } as const;

// Uploading one file or many: each file gets its product (found from the file's name where it can be), then they
// upload one after another with their progress. `product` fixes the product for every file.
export default function UploadPanel({ files, product, onClose, onDone }: { files: File[]; product?: ProductOption | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const call = useMemo(() => callWith(fetch), []);
  const [items, setItems] = useState<Item[]>(() =>
    files.map((file, i) => ({ key: `${i}:${file.name}`, file, product: product ?? null, by: null, replaces: null, replace: true, status: "ready", sent: 0 })),
  );
  const [matching, setMatching] = useState(!product && files.length > 0);
  const [running, setRunning] = useState(false);
  const [switched, setSwitched] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const patch = (key: string, changes: Partial<Item>) => setItems((list) => list.map((item) => (item.key === key ? { ...item, ...changes } : item)));

  const match = (targets: File[]) =>
    api<{ matches: FileMatch[] }>("/products/match", { filenames: targets.map((f) => f.name) }).then(
      ({ matches }) =>
        setItems((list) =>
          list.map((item) => {
            const found = matches.find((m) => m.filename === item.file.name);
            return found && !item.product && item.status === "ready" ? { ...item, product: found.product, by: found.by, replaces: found.replaces } : item;
          }),
        ),
      () => {},
    );

  useEffect(() => {
    if (!matching) return;
    match(files).finally(() => setMatching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving while files upload would lose them
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const add = (more: FileList | null) => {
    const extra = [...(more ?? [])];
    if (!extra.length) return;
    setItems((list) => [
      ...list,
      ...extra.map((file, i) => ({ key: `${list.length + i}:${file.name}`, file, product: product ?? null, by: null, replaces: null, replace: true, status: "ready" as const, sent: 0 })),
    ]);
    if (!product) match(extra);
  };

  const waiting = items.filter((item) => item.status === "ready" || item.status === "error");
  const unassigned = waiting.filter((item) => !item.product).length;
  const done = items.filter((item) => item.status === "done").length;
  const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);
  const sentBytes = items.reduce((sum, item) => sum + (item.status === "done" ? item.file.size : item.sent), 0);

  const start = async () => {
    setRunning(true);
    abort.current = new AbortController();
    let failed = 0;
    const nowDigital: string[] = [];
    for (const item of waiting) {
      if (abort.current.signal.aborted) break;
      patch(item.key, { status: "uploading", sent: 0, error: undefined });
      try {
        const saved = await uploadFile(
          call,
          item.file,
          { product_id: item.product!.id, replace_id: item.replace && item.replaces ? item.replaces.id : null },
          (sent) => patch(item.key, { sent }),
          abort.current.signal,
        );
        if (saved.now_digital) nowDigital.push(item.product!.name);
        patch(item.key, { status: "done", sent: item.file.size });
      } catch (error) {
        if ((error as Error).name === "AbortError") {
          patch(item.key, { status: "ready", sent: 0 });
          break;
        }
        failed++;
        patch(item.key, { status: "error", error: (error as Error).message });
      }
    }
    setRunning(false);
    setSwitched((names) => [...new Set([...names, ...nowDigital])]);
    onDone();
    if (failed) toast(`${plural(failed, "file")} didn't upload. Check the message on each and try again.`, "danger");
    else if (!abort.current.signal.aborted) toast(`${plural(waiting.length, "file")} uploaded.`);
  };

  const close = () => {
    if (running && !window.confirm("Stop uploading? Files that haven't finished won't be saved.")) return;
    abort.current?.abort();
    onClose();
  };

  const finished = !running && items.length > 0 && waiting.length === 0;
  return (
    <Drawer
      label="Upload files"
      title="Upload files"
      sub={items.length ? `${plural(items.length, "file")} · ${formatSize(totalBytes) || "0 KB"}` : "Files stay private in your own storage"}
      wide
      onClose={close}
      foot={
        finished ? (
          <K as="swell-button" onClick={onClose}>
            Done
          </K>
        ) : (
          <>
            <K as="swell-button" disabled={running || matching || !waiting.length || unassigned > 0 || undefined} loading={running || undefined} onClick={start}>
              {running ? `Uploading ${done + 1} of ${items.length}` : `Upload ${plural(waiting.length, "file")}`}
            </K>
            <K as="swell-button" variant="secondary" disabled={running || undefined} onClick={() => picker.current?.click()}>
              Add more files
            </K>
            <span className="grow" />
            {running ? (
              <span className="muted tabular" aria-live="polite">
                {totalBytes ? Math.round((sentBytes / totalBytes) * 100) : 0}%
              </span>
            ) : (
              unassigned > 0 && <span className="muted">Choose a product for {plural(unassigned, "file")}</span>
            )}
          </>
        )
      }
    >
      <input ref={picker} type="file" multiple hidden onChange={(e) => (add(e.currentTarget.files), (e.currentTarget.value = ""))} />
      {switched.length > 0 && (
        <div className="notice ok" role="status">
          <span>
            <span className="strong">{switched.join(", ")}</span> {switched.length === 1 ? "is now a Digital product" : "are now Digital products"}: checkout no longer asks buyers for a
            shipping address.
          </span>
        </div>
      )}
      {!items.length && (
        <button type="button" className="dropzone" onClick={() => picker.current?.click()}>
          <span className="strong">Choose files</span>
          <span className="muted">or drop them anywhere on the Files page</span>
        </button>
      )}
      <ul className="uploads">
        {items.map((item) => (
          <li key={item.key} className={item.status}>
            <div className="upload-head">
              <FileTile type={fileType(item.file.name)} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis">{item.file.name}</div>
                <div className="muted small">
                  {formatSize(item.file.size) || "Empty file"}
                  {item.status === "done" && " · Uploaded"}
                  {item.status === "uploading" && ` · ${item.file.size ? Math.round((item.sent / item.file.size) * 100) : 0}%`}
                  {item.status === "ready" && item.by && ` · ${BY[item.by]}`}
                  {item.status === "ready" && !item.product && !matching && !product && " · Choose its product"}
                </div>
              </div>
              {item.status === "done" ? (
                <span className="check-dot done" aria-label="Uploaded">
                  <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2.5 6.5 5 9l4.5-5.5" />
                  </svg>
                </span>
              ) : (
                !running && (
                  <button type="button" className="x" aria-label={`Remove ${item.file.name}`} onClick={() => setItems((list) => list.filter((other) => other.key !== item.key))}>
                    ×
                  </button>
                )
              )}
            </div>
            {item.status === "uploading" && (
              <span className="track" role="progressbar" aria-label={`Uploading ${item.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.file.size ? Math.round((item.sent / item.file.size) * 100) : 0}>
                <span className="fill accent" style={{ width: `${item.file.size ? (item.sent / item.file.size) * 100 : 0}%` }} />
              </span>
            )}
            {item.status === "error" && (
              <div className="notice danger small" role="alert">
                {item.error}
              </div>
            )}
            {(item.status === "ready" || item.status === "error") && !product && (
              <div className="upload-target">
                {matching && !item.product ? (
                  <span className="sk" style={{ height: 34 }} />
                ) : (
                  <ProductPicker compact value={item.product} onChange={(next) => patch(item.key, { product: next, by: null, replaces: null })} />
                )}
              </div>
            )}
            {(item.status === "ready" || item.status === "error") && item.replaces && (
              <K
                as="swell-checkbox"
                label={`Replace “${item.replaces.name}”`}
                hint="Everyone who already bought it gets this version. Unticked, it's added as another file."
                checked={item.replace || undefined}
                on={{ change: (e) => patch(item.key, { replace: e.currentTarget.checked }) }}
              />
            )}
          </li>
        ))}
      </ul>
    </Drawer>
  );
}
