"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { moveFocus, swap } from "@/lib/focus";
import type { FileMatch, ProductOption } from "@/lib/types";
import { callWith, uploadFile } from "@/lib/upload";
import { CheckDot, FileTile, fileType, formatSize, plural } from "./bits";
import { CloseButton, Drawer } from "./drawer";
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

const BY = { sku: "Matched by SKU", slug: "Matched by web address", name: "Matched by name" } as const;

// Uploading one file or many: each file gets its product (found from the file's name where it can be), then they
// upload one after another with their progress. `product` fixes the product for every file.
export default function UploadPanel({ files, product, onClose, onDone }: { files: File[]; product?: ProductOption | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const call = useMemo(() => callWith(fetch), []);
  const [items, setItems] = useState<Item[]>(() =>
    files.map((file, i) => ({ key: `${i}:${file.name}`, file, product: product ?? null, by: null, replaces: null, replace: true, status: "ready", sent: 0 })),
  );
  const [matching, setMatching] = useState(!product && files.length > 0);
  // The files being uploaded, by key. Ones dropped meanwhile are for the next upload.
  const [run, setRun] = useState<string[] | null>(null);
  const running = run !== null;
  const [stopping, setStopping] = useState(false);
  const [switched, setSwitched] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // The panel's main button, as it is by then: Upload, how far it is, or Done
  const main = () => foot.current?.querySelector("swell-button:not([variant], [disabled])");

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

  const add = (extra: File[]) => {
    if (!extra.length) return;
    setItems((list) => [
      ...list,
      ...extra.map((file, i) => ({ key: `${list.length + i}:${file.name}`, file, product: product ?? null, by: null, replaces: null, replace: true, status: "ready" as const, sent: 0 })),
    ]);
    if (!product) match(extra);
  };

  // The focus goes to the file now in its place, else to the one before it, else to choosing files
  const remove = (key: string, at: number) =>
    swap(
      () => setItems((list) => list.filter((item) => item.key !== key)),
      () => rows.current!.children[at] ?? rows.current!.lastElementChild ?? rows.current!.previousElementSibling,
    );

  // More files dropped on the page while the panel is open
  const dropped = useRef(files);
  useEffect(() => {
    if (files === dropped.current) return;
    dropped.current = files;
    add(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const waiting = items.filter((item) => item.status === "ready" || item.status === "error");
  const unassigned = waiting.filter((item) => !item.product).length;
  const own = items.filter((item) => run?.includes(item.key));
  const at = own.findIndex((item) => item.status === "uploading") + 1;
  const bytes = (list: Item[]) => list.reduce((sum, item) => sum + item.file.size, 0);
  const sentBytes = own.reduce((sum, item) => sum + (item.status === "done" ? item.file.size : item.sent), 0);

  const start = async () => {
    setRun(waiting.map((item) => item.key));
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
        patch(item.key, { status: "error", sent: 0, error: (error as Error).message });
      }
    }
    swap(() => (setRun(null), setStopping(false)), main);
    setSwitched((names) => [...new Set([...names, ...nowDigital])]);
    onDone();
    if (failed) toast(`${plural(failed, "file")} didn't upload. Check the message on each and try again.`, "danger");
    else if (!abort.current.signal.aborted) toast(`${plural(waiting.length, "file")} uploaded.`);
  };

  // Closing while files upload asks first, in the panel's last row. The focus goes to "Keep uploading", wherever it was.
  const close = () => {
    if (!running) return onClose();
    flushSync(() => setStopping(true));
    moveFocus(foot.current?.querySelector("swell-button"));
  };

  const finished = !running && items.length > 0 && waiting.length === 0;
  return (
    <Drawer
      label="Upload files"
      title="Upload files"
      sub={items.length ? `${plural(items.length, "file")} · ${formatSize(bytes(items)) || "0 KB"}` : "Files stay private in your own storage"}
      wide
      onClose={close}
      foot={
        <div className="row spread" ref={foot}>
          {stopping && running ? (
            <>
              <span role="alert">Stop uploading? Files that haven&apos;t finished won&apos;t be saved.</span>
              <span key="question" className="row">
                <K as="swell-button" variant="secondary" onClick={() => swap(() => setStopping(false), main)}>
                  Keep uploading
                </K>
                <K as="swell-button" variant="destructive" onClick={() => (abort.current?.abort(), onClose())}>
                  Stop
                </K>
              </span>
            </>
          ) : finished ? (
            <>
              <span />
              <K as="swell-button" onClick={onClose}>
                Done
              </K>
            </>
          ) : (
            <>
              <span className="muted tabular" aria-live="polite">
                {running ? `${bytes(own) ? Math.round((sentBytes / bytes(own)) * 100) : 0}% uploaded` : unassigned > 0 && !matching && `Choose a product for ${plural(unassigned, "file")}`}
              </span>
              <span className="row">
                <K as="swell-button" variant="secondary" disabled={running || undefined} onClick={() => picker.current?.click()}>
                  Add more files
                </K>
                <K as="swell-button" disabled={(!running && (matching || !waiting.length || unassigned > 0)) || undefined} loading={running || undefined} onClick={start}>
                  {running ? `Uploading ${at || 1} of ${own.length}` : waiting.length ? `Upload ${plural(waiting.length, "file")}` : "Upload"}
                </K>
              </span>
            </>
          )}
        </div>
      }
    >
      <input ref={picker} type="file" multiple hidden onChange={(e) => (swap(() => add([...(e.currentTarget.files ?? [])]), () => rows.current?.firstElementChild), (e.currentTarget.value = ""))} />
      {switched.length > 0 && (
        <div className="callout ok" role="status">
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
      <ul className="uploads" ref={rows}>
        {items.map((item, i) => (
          <li key={item.key} className={item.status} tabIndex={-1}>
            <div className="cell">
              <FileTile type={fileType(item.file.name)} />
              <div className="grow">
                <div className="ellipsis" style={{ fontWeight: 500 }}>{item.file.name}</div>
                <div className="muted small">
                  {formatSize(item.file.size) || "Empty file"}
                  {item.status === "done" && " · Uploaded"}
                  {item.status === "uploading" && ` · ${item.file.size ? Math.round((item.sent / item.file.size) * 100) : 0}%`}
                  {item.status === "ready" && running && (own.includes(item) ? " · Waiting" : " · For the next upload")}
                  {item.status === "ready" && !running && item.by && ` · ${BY[item.by]}`}
                  {item.status === "ready" && !item.product && !matching && !product && !running && " · Choose its product"}
                </div>
              </div>
              {item.status === "done" ? (
                <CheckDot done label="Uploaded" />
              ) : (
                !running && <CloseButton label={`Remove ${item.file.name}`} onClick={() => remove(item.key, i)} />
              )}
            </div>
            {item.status === "uploading" && (
              <span className="track" role="progressbar" aria-label={`Uploading ${item.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.file.size ? Math.round((item.sent / item.file.size) * 100) : 0}>
                <span style={{ width: `${item.file.size ? (item.sent / item.file.size) * 100 : 0}%` }} />
              </span>
            )}
            {item.status === "error" && (
              <div className="error-text" role="alert">
                {item.error}
              </div>
            )}
            {(item.status === "ready" || item.status === "error") &&
              !running &&
              !product &&
              (matching && !item.product ? (
                <span className="sk" style={{ height: 34 }} />
              ) : (
                <ProductPicker compact label={`Product for ${item.file.name}`} value={item.product} onChange={(next) => patch(item.key, { product: next, by: null, replaces: null })} />
              ))}
            {(item.status === "ready" || item.status === "error") && !running && item.replaces && (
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
