"use client";

import { useEffect, useRef, useState } from "react";
import type { FileList, FileRow, ProductOption } from "@/lib/types";
import { FileTile, formatSize, number, Thumb } from "./bits";
import { DateText } from "./date";
import FilePanel from "./file-panel";
import { K } from "./kit";
import { ListFoot, NoMatch, ProductChip, SearchField, useFilters } from "./list";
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
  const { params, busy, search, setSearch, go, clear, refresh } = useFilters("/files");
  const [open, setOpen] = useState<FileRow | "link" | null>(null);
  const [upload, setUpload] = useState<File[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const productUrl = (id: string) => `${productUrlBase}${id}`;

  // Files dropped anywhere on the page. While a file or link is open they are ignored: its panel may hold changes.
  useEffect(() => {
    if (!storageReady) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event) || open) return;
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
      if (dropped.length && !open) setUpload(dropped);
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
  }, [storageReady, open]);

  const rows = list.files;
  const searched = params.get("search") || "";
  const none = !list.counts.all && !searched && !product;
  const startUpload = () => (storageReady ? picker.current?.click() : window.open(settingsUrl, "_blank", "noreferrer"));

  return (
    <>
      <input ref={picker} type="file" multiple hidden onChange={(e) => (setUpload([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ""))} />
      {!storageReady && list.counts.all > 0 && (
        <div className="callout">
          <span>
            <span className="strong">Uploads need your file storage.</span> Connect a Cloudflare R2, Amazon S3, Backblaze B2 or Wasabi bucket in the app&apos;s settings. Links work without it.
          </span>
          <a className="btn" href={settingsUrl} target="_blank" rel="noreferrer">
            Connect storage
          </a>
        </div>
      )}
      <div className="card">
        {!none && (
          <div className="toolbar">
            <K as="swell-radio" appearance="segmented" aria-label="Kind" value={kind} on={{ change: (e) => go({ kind: e.currentTarget.value === "all" ? null : e.currentTarget.value }) }}>
              {KINDS.map((k) => (
                <K as="swell-radio-option" key={k.value} value={k.value} data-on={k.value === kind}>
                  {k.label} <span data-count>{number(list.counts[k.value])}</span>
                </K>
              ))}
            </K>
            <SearchField label="Search files and links" value={search} onChange={setSearch} />
            {product && <ProductChip name={product.name} onRemove={() => go({ product: null })} />}
            <span className="end">
              <K as="swell-button" variant="secondary" onClick={() => setOpen("link")}>
                Add link
              </K>
              <K as="swell-button" onClick={startUpload}>
                Upload files
              </K>
            </span>
          </div>
        )}

        {rows.length ? (
          <>
            <div className={`tbl-wrap${busy ? " busy" : ""}`}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="name">Name</th>
                    <th className="text hide-m">File</th>
                    <th className="name hide-s">Product</th>
                    <th className="hide-m">Version</th>
                    <th className="num hide-s">Size</th>
                    <th className="num" title="Downloads in the last 30 days">
                      Downloads
                    </th>
                    <th className="hide-s">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((file) => {
                    const productName = file.product?.name ?? "Deleted product";
                    return (
                      <tr key={file.id} className="clickable" onClick={() => setOpen(file)}>
                        <td className="name">
                          <div className="cell">
                            <FileTile type={file.type} link={file.kind === "link"} />
                            <div className="ellipsis">
                              <button type="button" className="rowlink ellipsis" onClick={(e) => (e.stopPropagation(), setOpen(file))}>
                                {file.name}
                              </button>
                              <div className="at-s muted small">
                                <div className="cell">
                                  <span className="ellipsis">{productName}</span>
                                  {file.variant && <span>Only {file.variant}</span>}
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="text hide-m muted">{file.kind === "file" ? file.filename : file.type}</td>
                        <td className="name hide-s">
                          <div className="cell">
                            <Thumb src={file.product?.image} />
                            <div className="ellipsis">
                              {productName}
                              {file.variant && <div className="at-m ellipsis muted small">Only {file.variant}</div>}
                            </div>
                            {file.variant && <span className="muted hide-m">Only {file.variant}</span>}
                          </div>
                        </td>
                        <td className="hide-m">{file.version || <span className="muted">–</span>}</td>
                        <td className="num hide-s">{formatSize(file.size) || <span className="muted">–</span>}</td>
                        <td className="num">{file.downloads ? number(file.downloads) : <span className="muted">0</span>}</td>
                        <td className="hide-s muted">
                          <DateText iso={file.date_updated} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ListFoot list={list} one={kind === "all" ? "file or link" : kind} many={kind === "all" ? "files and links" : undefined} onPage={(page) => go({ page: String(page) })} />
          </>
        ) : !none ? (
          <NoMatch
            what={kind === "all" ? "files or links" : `${kind}s`}
            search={searched}
            all={list.counts.all}
            onAll={() => go({ kind: null })}
            onClear={searched || product ? () => clear() : undefined}
          />
        ) : (
          <div className="empty">
            <h3>No files or links yet</h3>
            <p>
              {storageReady
                ? "Drop files here, or upload them. Name a file after its product (its name or SKU) and it finds its product by itself."
                : "Sell a link to Dropbox, Google Drive, Vimeo or any other site right away. To upload files, connect your own storage first: your files stay private in it."}
            </p>
            <div className="row">
              {storageReady ? (
                <>
                  <K as="swell-button" variant="secondary" onClick={() => setOpen("link")}>
                    Add a link
                  </K>
                  <K as="swell-button" onClick={startUpload}>
                    Upload files
                  </K>
                </>
              ) : (
                <>
                  <a className="btn" href={settingsUrl} target="_blank" rel="noreferrer">
                    Connect storage
                  </a>
                  <K as="swell-button" onClick={() => setOpen("link")}>
                    Add a link
                  </K>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {dragging && (
        <div className="drop-veil" aria-hidden="true">
          <h2>Drop files to upload</h2>
          <div className="second">Each file finds its product by name or SKU</div>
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
