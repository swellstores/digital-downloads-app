"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { FileList, FileRow, ProductOption } from "@/lib/types";
import { PAGE_SIZE } from "@/lib/types";
import { FileTile, formatDate, formatSize, Thumb } from "./bits";
import FilePanel from "./file-panel";
import { K } from "./kit";
import UploadPanel from "./upload-panel";

const KINDS = [
  { value: "all", label: "All" },
  { value: "file", label: "Files" },
  { value: "link", label: "Links" },
] as const;

// Every file and link the store sells, across its products. The filters live in the page address and the server
// sends the matching list; a row opens the file in a panel over the list. Files dropped anywhere on the page start
// an upload.
export default function Files({
  list,
  kind,
  product,
  storageReady,
  settingsUrl,
  productUrlBase,
}: {
  list: FileList;
  kind: string;
  product: ProductOption | null;
  storageReady: boolean;
  settingsUrl: string;
  productUrlBase: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, startTransition] = useTransition();
  const [search, setSearch] = useState(params.get("search") || "");
  const [open, setOpen] = useState<FileRow | "link" | null>(null);
  const [upload, setUpload] = useState<File[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const productUrl = (id: string) => `${productUrlBase}${id}`;

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "" || (key === "kind" && value === "all")) next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => router.replace(`/files${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  const refresh = () => startTransition(() => router.refresh());

  useEffect(() => {
    if (search === (params.get("search") || "")) return;
    const timer = setTimeout(() => go({ search }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Files dropped anywhere on the page
  useEffect(() => {
    if (!storageReady) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(depth - 1, 0);
      if (!depth) setDragging(false);
    };
    const over = (event: DragEvent) => hasFiles(event) && event.preventDefault();
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = [...(event.dataTransfer?.files ?? [])].filter((file) => file.size > 0 || file.type);
      if (dropped.length) setUpload(dropped);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [storageReady]);

  const rows = list.files;
  const filtered = Boolean(params.get("search") || product || kind !== "all");
  const first = (list.page - 1) * PAGE_SIZE + 1;
  const startUpload = () => (storageReady ? picker.current?.click() : window.open(settingsUrl, "_blank", "noreferrer"));

  return (
    <>
      <input ref={picker} type="file" multiple hidden onChange={(e) => (setUpload([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ""))} />
      {!storageReady && list.counts.all > 0 && (
        <div className="notice">
          <span>
            <span className="strong">Uploads need your file storage.</span> Connect a Cloudflare R2, Amazon S3, Backblaze B2 or Wasabi bucket in the app&apos;s settings. Links work without it.
          </span>
          <a className="btn" href={settingsUrl} target="_blank" rel="noreferrer">
            Connect storage
          </a>
        </div>
      )}
      <div className="card">
        <div className="toolbar">
          <K as="swell-radio" appearance="segmented" aria-label="Kind" value={kind} on={{ change: (e) => go({ kind: e.currentTarget.value }) }}>
            {KINDS.map((k) => (
              <K as="swell-radio-option" key={k.value} value={k.value} data-on={k.value === kind}>
                {k.label} <span className="muted">{list.counts[k.value]}</span>
              </K>
            ))}
          </K>
          <div className="search">
            <K as="swell-input" type="search" placeholder="Search files and links" aria-label="Search files and links" value={search} on={{ input: (e) => setSearch(e.currentTarget.value) }} />
          </div>
          {product && (
            <K as="swell-chip" on={{ remove: () => go({ product: null }) }}>
              {product.name}
            </K>
          )}
          <span className="grow" />
          <K as="swell-button" variant="secondary" onClick={() => setOpen("link")}>
            Add link
          </K>
          <K as="swell-button" onClick={startUpload}>
            Upload files
          </K>
        </div>

        {!rows.length ? (
          filtered ? (
            <div className="empty">
              <h3>Nothing matches</h3>
              <p className="muted">Try another search, or look under All.</p>
            </div>
          ) : (
            <div className="empty">
              <h3>No files or links yet</h3>
              <p className="muted" style={{ maxWidth: 480 }}>
                {storageReady
                  ? "Drop files here, or upload them. Name a file after its product (its name or SKU) and it finds its product by itself."
                  : "Sell a link to Dropbox, Google Drive, Vimeo or any other site right away. To upload files, connect your own storage first: your files stay private in it."}
              </p>
              <div className="row" style={{ marginTop: 8 }}>
                <K as="swell-button" onClick={storageReady ? startUpload : () => setOpen("link")}>
                  {storageReady ? "Upload files" : "Add a link"}
                </K>
                {storageReady ? (
                  <K as="swell-button" variant="secondary" onClick={() => setOpen("link")}>
                    Add a link
                  </K>
                ) : (
                  <a className="btn" href={settingsUrl} target="_blank" rel="noreferrer">
                    Connect storage
                  </a>
                )}
              </div>
            </div>
          )
        ) : (
          <div className={`tbl-wrap${busy ? " busy" : ""}`}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Product</th>
                  <th>Version</th>
                  <th className="num">Size</th>
                  <th className="num" title="Downloads in the last 30 days">
                    Downloads
                  </th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((file) => (
                  <tr key={file.id} className="clickable" onClick={() => setOpen(file)}>
                    <td>
                      <div className="file-cell">
                        <FileTile type={file.type} link={file.kind === "link"} />
                        <div style={{ minWidth: 0 }}>
                          <button type="button" className="title rowlink" onClick={(e) => (e.stopPropagation(), setOpen(file))}>
                            {file.name}
                          </button>
                          <div className="muted small ellipsis">{file.kind === "file" ? file.filename : file.type}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="product-cell">
                        <Thumb src={file.product?.image} />
                        <span style={{ minWidth: 0 }}>
                          <span className="ellipsis block">{file.product?.name ?? "Deleted product"}</span>
                          {file.variant && <span className="muted small">Only {file.variant}</span>}
                        </span>
                      </div>
                    </td>
                    <td className="nowrap">{file.version || <span className="muted">–</span>}</td>
                    <td className="num nowrap">{formatSize(file.size) || <span className="muted">–</span>}</td>
                    <td className="num">{file.downloads ? file.downloads.toLocaleString("en-US") : <span className="muted">0</span>}</td>
                    <td className="nowrap muted">{formatDate(file.date_updated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="tbl-foot">
            <span>
              {first}–{first + rows.length - 1} of {list.count.toLocaleString("en-US")}
            </span>
            <span className="row">
              <K as="swell-button" size="small" variant="secondary" disabled={list.page <= 1 || undefined} onClick={() => go({ page: String(list.page - 1) })}>
                Previous
              </K>
              <K as="swell-button" size="small" variant="secondary" disabled={list.page >= list.pages || undefined} onClick={() => go({ page: String(list.page + 1) })}>
                Next
              </K>
            </span>
          </div>
        )}
      </div>

      {dragging && (
        <div className="drop-veil" aria-hidden="true">
          <div>
            <div className="strong">Drop files to upload</div>
            <div className="muted">Each file finds its product by name or SKU</div>
          </div>
        </div>
      )}
      {upload && <UploadPanel files={upload} product={product} onClose={() => setUpload(null)} onDone={refresh} />}
      {open && (
        <FilePanel
          key={open === "link" ? "new" : open.id}
          file={open === "link" ? undefined : open}
          product={open === "link" ? product : undefined}
          productUrl={productUrl}
          onClose={() => setOpen(null)}
          onChanged={refresh}
        />
      )}
    </>
  );
}
