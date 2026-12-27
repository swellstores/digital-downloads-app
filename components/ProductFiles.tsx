import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentProps } from "@swell/apps-sdk/components";
import type { FileRow, ProductOption } from "../frontend/lib/types";
import { uploadFile, type Call } from "../frontend/lib/upload";
import { Btn, formatSize, LINE, LIST, ManageLink, MUTED, plural, Progress, ROOT, ROW, Tile, useCall, useLoad } from "./lib/ui";

// The Digital delivery tab on a product's page in the dashboard: the files and links buyers get, managed right there.
// Every change is saved at once through the app's admin routes, so the field holds no value of its own and the
// dashboard's Save has nothing of it to send.
export const config = {
  description: "A product's files and links, managed in its Digital delivery tab",
  ui: true,
};

interface Context {
  record?: { id?: string };
}

// What GET /products/<id> answers
interface Loaded {
  product: ProductOption;
  files: FileRow[];
  storage_ready: boolean;
}

interface Saved {
  file: FileRow;
  // The product was switched to Digital, so checkout no longer asks for a shipping address
  now_digital?: boolean;
}

interface Upload {
  key: number;
  name: string;
  size: number;
  sent: number;
  error?: string;
}

const FORM = { display: "grid", gap: "12px", padding: "12px", borderRadius: "var(--swell-border-radius, 8px)", background: "var(--swell-color-secondary-background)" };
// Fields beside each other, their tops in line whether or not they have a hint
const FIELDS = { display: "grid", gap: "12px", alignItems: "start", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" };
const SR_ONLY = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" };
const message = (e: unknown) => (e as Error).message;

export default function ProductFiles({ context, fetch }: ComponentProps<unknown, Context>) {
  const id = context?.record?.id;
  const call = useCall(fetch);
  const { data, setData, error, reload } = useLoad<Loaded>(call, id ? `/products/${id}` : null);
  // Addresses in the dashboard, which this frame doesn't know: the app's settings and its own Files page
  const { data: links } = useLoad<{ settings_url: string; manage_url: string }>(call, id ? `/products/${id}/links` : null);
  const [notice, setNotice] = useState<{ type: "success" | "danger"; text: string } | null>(null);
  const [nowDigital, setNowDigital] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [moved, setMoved] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const uploadKey = useRef(0);
  const sortTimer = useRef<ReturnType<typeof setTimeout>>();
  const sorting = useRef<Promise<unknown>>(Promise.resolve());
  const orderAtDragStart = useRef("");
  // What gets the focus once the change is drawn, when the change takes away or re-inserts what had it
  const focusNext = useRef<string | null>(null);
  // The list as last rendered, for work that runs later (saving the order)
  const shown = useRef<FileRow[]>([]);
  shown.current = data?.files ?? [];

  useEffect(() => {
    if (!focusNext.current) return;
    // Not while the merchant types in the dashboard around the field
    if (document.hasFocus()) root.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });
  // For a change that follows a request: only if the focus is still in the part that goes
  const focusAfter = (going: string, next: string) => {
    if (root.current?.querySelector(going)?.contains(document.activeElement)) focusNext.current = next;
  };

  if (!id) return <swell-text>Save the product to add files.</swell-text>;

  const files = data?.files ?? [];
  const setFiles = (change: (files: FileRow[]) => FileRow[]) => setData((d) => d && { ...d, files: change(d.files) });
  const ok = (text: string) => setNotice({ type: "success", text });
  const failed = (e: unknown) => setNotice({ type: "danger", text: message(e) });

  // Saves the order shown, once the list has settled: several quick moves are one save, and saves never overlap
  const saveOrderSoon = (delay: number) => {
    clearTimeout(sortTimer.current);
    sortTimer.current = setTimeout(() => {
      const ids = shown.current.map((file) => file.id);
      sorting.current = sorting.current
        .then(() => call(`/products/${id}`, { json: { action: "sort", ids } }))
        .catch((e) => {
          failed(e);
          reload();
        });
    }, delay);
  };

  const move = (fileId: string, to: number) =>
    setFiles((list) => {
      const from = list.findIndex((file) => file.id === fileId);
      if (from < 0 || to < 0 || to >= list.length || from === to) return list;
      const next = [...list];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });

  // Ends a reorder drag. Both the handle's dragend and the row's drop call it: a browser may skip dragend for a
  // source that was re-inserted while it was dragged, and the two saves fold into one.
  const endDrag = () => {
    setDragging(null);
    if (shown.current.map((file) => file.id).join() !== orderAtDragStart.current) saveOrderSoon(0);
  };

  const added = (saved: Saved, text: string) => {
    setFiles((list) => [...list, saved.file]);
    if (saved.now_digital) {
      setNowDigital(true);
      setData((d) => d && { ...d, product: { ...d.product, ships: false } });
    }
    ok(text);
    // A new file has no position yet: saving the order keeps it last, as shown, for buyers too
    saveOrderSoon(0);
  };

  const patchUpload = (key: number, changes: Partial<Upload>) => setUploads((list) => list.map((upload) => (upload.key === key ? { ...upload, ...changes } : upload)));

  const upload = async (picked: File[]) => {
    const batch = picked.map((file) => ({ file, key: uploadKey.current++ }));
    setUploads((list) => [...list, ...batch.map(({ file, key }) => ({ key, name: file.name, size: file.size, sent: 0 }))]);
    for (const { file, key } of batch) {
      try {
        const saved: Saved = await uploadFile(call, file, { product_id: id }, (sent) => patchUpload(key, { sent }));
        setUploads((list) => list.filter((item) => item.key !== key));
        added(saved, `${file.name} uploaded.`);
      } catch (e) {
        patchUpload(key, { error: message(e) });
      }
    }
  };

  const remove = async (file: FileRow) => {
    setBusy(true);
    try {
      await call(`/files/${file.id}`, { json: { action: "delete" } });
      setFiles((list) => list.filter((other) => other.id !== file.id));
      focusAfter("li:has([data-keep])", "[data-add]");
      ok(`${file.kind === "file" ? "File" : "Link"} removed.`);
    } catch (e) {
      focusAfter("li:has([data-keep])", `[data-remove="${file.id}"]`);
      failed(e);
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const closeLinkForm = () => {
    setAdding(false);
    focusAfter("[data-link]", "[data-add]");
  };

  const isFileDrag = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));

  return (
    <div
      ref={root}
      style={ROOT}
      // Files can be dropped anywhere on the field. Without this, a drop beside the drop zone would open the file
      // in the field's frame, in place of the field.
      onDragOver={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        setDropping(false);
        if (data?.storage_ready) upload([...(event.dataTransfer?.files ?? [])]);
      }}
    >
      {error && <swell-status type="danger">{error}</swell-status>}
      {notice && <swell-status type={notice.type}>{notice.text}</swell-status>}
      {nowDigital && <swell-status type="success">This is now a Digital product: checkout no longer asks for a shipping address.</swell-status>}
      {!data && !error && <swell-skeleton />}

      {data && (
        <>
          {data.product.ships && files.length > 0 && <swell-status appearance="quiet">This product also ships, so buyers are asked for an address.</swell-status>}
          {!files.length && <swell-text>No files yet. Buyers get what you add here right after they pay.</swell-text>}

          {files.length > 0 && (
            <ul style={{ ...LIST, borderTop: LINE }}>
              {files.map((file, index) => (
                <li
                  key={file.id}
                  style={{ display: "grid", gap: "10px", padding: "10px 0", borderBottom: LINE, opacity: dragging === file.id ? 0.4 : 1 }}
                  onDragOver={(event) => {
                    if (!dragging) return;
                    event.preventDefault();
                    if (file.id === dragging) return;
                    // The dragged row takes this one's place once the pointer is past its middle; sooner, rows of
                    // different heights would swap back and forth
                    const box = event.currentTarget.getBoundingClientRect();
                    const past = event.clientY > box.top + box.height / 2;
                    if (files.findIndex((other) => other.id === dragging) < index ? past : !past) move(dragging, index);
                  }}
                  onDrop={(event) => {
                    if (!dragging) return;
                    event.preventDefault();
                    endDrag();
                  }}
                >
                  <div style={ROW}>
                    <span
                      role="button"
                      tabIndex={0}
                      draggable
                      data-handle={file.id}
                      aria-label={`Reorder ${file.name}`}
                      aria-describedby="reorder-hint"
                      title="Drag to reorder, or press the up and down arrow keys"
                      style={{ flex: "none", display: "inline-flex", padding: "6px 2px", color: MUTED, cursor: "grab", borderRadius: "var(--swell-border-xsmall-radius, 4px)" }}
                      onDragStart={(event) => {
                        if (!event.dataTransfer) return;
                        event.dataTransfer.effectAllowed = "move";
                        // Firefox starts a drag only when it carries data
                        event.dataTransfer.setData("text/plain", file.name);
                        // Show the whole row moving, not only its handle
                        const row = event.currentTarget.closest("li");
                        if (row) event.dataTransfer.setDragImage(row, 12, 20);
                        orderAtDragStart.current = files.map((other) => other.id).join();
                        setDragging(file.id);
                      }}
                      onDragEnd={endDrag}
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                        event.preventDefault();
                        const to = index + (event.key === "ArrowUp" ? -1 : 1);
                        if (to < 0 || to >= files.length) return;
                        move(file.id, to);
                        focusNext.current = `[data-handle="${file.id}"]`;
                        setMoved(`${file.name} moved to position ${to + 1} of ${files.length}`);
                        saveOrderSoon(600);
                      }}
                    >
                      <svg viewBox="0 0 10 16" width="10" height="16" fill="currentColor" aria-hidden="true">
                        <circle cx="2" cy="3" r="1.4" />
                        <circle cx="8" cy="3" r="1.4" />
                        <circle cx="2" cy="8" r="1.4" />
                        <circle cx="8" cy="8" r="1.4" />
                        <circle cx="2" cy="13" r="1.4" />
                        <circle cx="8" cy="13" r="1.4" />
                      </svg>
                    </span>
                    <Tile type={file.type} link={file.kind === "link"} />
                    <div style={{ flex: "1 1 200px", minWidth: 0, display: "grid", gap: "2px" }}>
                      <swell-text type="strong">{file.name}</swell-text>
                      <span style={{ color: MUTED, overflowWrap: "anywhere" }}>
                        {[file.kind === "file" ? file.filename : file.type, formatSize(file.size), file.version && `Version ${file.version}`, file.variant && `Only ${file.variant}`].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <span style={{ color: MUTED }}>{plural(file.downloads, "download")} in the last 30 days</span>
                    <div style={{ display: "flex", gap: "4px", marginLeft: "auto" }}>
                      <Btn
                        size="small"
                        variant="secondary"
                        appearance="plain"
                        data-edit={file.id}
                        aria-label={`Edit ${file.name}`}
                        aria-expanded={editing === file.id}
                        onClick={() => (setRemoving(null), setEditing(editing === file.id ? null : file.id))}
                      >
                        Edit
                      </Btn>
                      <Btn
                        size="small"
                        variant="destructive"
                        appearance="plain"
                        data-remove={file.id}
                        aria-label={`Remove ${file.name}`}
                        aria-expanded={removing === file.id}
                        onClick={() => {
                          setEditing(null);
                          setRemoving(file.id);
                          focusNext.current = "[data-keep]";
                        }}
                      >
                        Remove
                      </Btn>
                    </div>
                  </div>
                  {removing === file.id && (
                    <div style={ROW}>
                      <span role="alert" style={{ flex: "1 1 260px" }}>
                        Remove {file.name}? Buyers lose it at once.{file.kind === "file" ? " The file stays in your storage." : ""}
                      </span>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <Btn
                          size="small"
                          variant="secondary"
                          data-keep
                          onClick={() => {
                            setRemoving(null);
                            focusNext.current = `[data-remove="${file.id}"]`;
                          }}
                        >
                          Cancel
                        </Btn>
                        <Btn size="small" variant="destructive" loading={busy} onClick={() => remove(file)}>
                          Remove
                        </Btn>
                      </div>
                    </div>
                  )}
                  {editing === file.id && (
                    <Editor
                      file={file}
                      product={data.product}
                      call={call}
                      onSaved={(next, text) => {
                        setFiles((list) => list.map((other) => (other.id === next.id ? next : other)));
                        ok(text);
                      }}
                      onClose={() => {
                        setEditing(null);
                        focusAfter(`li:has([data-edit="${file.id}"])`, `[data-edit="${file.id}"]`);
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <span id="reorder-hint" style={SR_ONLY}>
            Press the up and down arrow keys to move it
          </span>
          <span aria-live="polite" style={SR_ONLY}>
            {moved}
          </span>

          {uploads.length > 0 && (
            <ul style={{ ...LIST, display: "grid", gap: "8px" }}>
              {uploads.map((item) => (
                <li key={item.key} style={{ display: "grid", gap: "4px" }}>
                  <div style={{ ...ROW, justifyContent: "space-between" }}>
                    <span style={{ overflowWrap: "anywhere" }}>
                      {item.name}
                      <span style={{ color: MUTED }}>
                        {" "}
                        · {formatSize(item.size) || "Empty file"}
                        {!item.error && ` · ${item.size ? Math.round((item.sent / item.size) * 100) : 0}%`}
                      </span>
                    </span>
                    {item.error && (
                      <Btn size="small" variant="secondary" appearance="plain" onClick={() => (setUploads((list) => list.filter((other) => other.key !== item.key)), (focusNext.current = "[data-add]"))}>
                        Dismiss
                      </Btn>
                    )}
                  </div>
                  {item.error ? <swell-status type="danger">{item.error}</swell-status> : <Progress value={item.size ? item.sent / item.size : 0} label={`Uploading ${item.name}`} />}
                </li>
              ))}
            </ul>
          )}

          {!data.storage_ready && (
            <swell-status>
              Uploads need your file storage. Connect a Cloudflare R2, Amazon S3, Backblaze B2 or Wasabi bucket in the app's settings. Links work without it.
              {links && (
                <swell-button slot="end" size="xsmall" variant="secondary" href={links.settings_url} target="_blank" rel="noreferrer">
                  Connect storage
                </swell-button>
              )}
            </swell-status>
          )}
          <div style={ROW}>
            {data.storage_ready && (
              <div
                style={{
                  ...ROW,
                  flex: "1 1 260px",
                  justifyContent: "center",
                  padding: "10px 14px",
                  border: `1px dashed var(${dropping ? "--swell-color-accent" : "--swell-color-secondary-border"})`,
                  borderRadius: "var(--swell-border-radius, 8px)",
                  background: dropping ? "var(--swell-color-secondary-background)" : "transparent",
                }}
              >
                <span>Drop files here or</span>
                <Btn size="small" variant="secondary" onClick={() => picker.current?.click()}>
                  choose files
                </Btn>
                <input
                  ref={picker}
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  onChange={(event) => {
                    upload([...(event.currentTarget.files ?? [])]);
                    event.currentTarget.value = "";
                  }}
                />
              </div>
            )}
            {!adding && (
              <Btn size="small" variant="secondary" data-add onClick={() => (setAdding(true), (focusNext.current = "[data-link]"))}>
                Add a link
              </Btn>
            )}
          </div>
          {adding && <LinkForm productId={id} call={call} onAdded={(saved) => (added(saved, "Link added."), closeLinkForm())} onClose={closeLinkForm} />}

          <div style={{ ...ROW, justifyContent: "space-between" }}>
            {files.length > 0 && <EmailBuyers productId={id} fileId={files[0].id} call={call} />}
            {links && <ManageLink href={links.manage_url} />}
          </div>
        </>
      )}
    </div>
  );
}

// A row's editor: what buyers see of the file, which variant includes it, and the file or link itself
function Editor({ file, product, call, onSaved, onClose }: { file: FileRow; product: ProductOption; call: Call; onSaved: (file: FileRow, text: string) => void; onClose: () => void }) {
  const [name, setName] = useState(file.name);
  const [version, setVersion] = useState(file.version ?? "");
  const [variant, setVariant] = useState(file.variant_id ?? "");
  const [url, setUrl] = useState(file.url ?? "");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const isLink = file.kind === "link";
  const ready = Boolean(name.trim()) && (!isLink || /^https:\/\/\S+/i.test(url.trim()));

  const save = async () => {
    setBusy("save");
    setError("");
    try {
      const { file: saved } = await call(`/files/${file.id}`, { json: { action: "update", name, version, variant_id: variant || null, ...(isLink ? { url } : {}) } });
      // The answer has no download count: keep the one shown
      onSaved({ ...saved, downloads: file.downloads }, "Saved.");
      onClose();
    } catch (e) {
      setError(message(e));
      setBusy("");
    }
  };

  // Replacing keeps the same entry, so everyone who already bought it gets the new file
  const replace = async (picked?: File) => {
    if (!picked) return;
    setBusy("replace");
    setError("");
    setProgress(0);
    try {
      const saved: Saved = await uploadFile(call, picked, { product_id: file.product_id, replace_id: file.id }, (sent) => setProgress(picked.size ? sent / picked.size : 1));
      onSaved({ ...saved.file, downloads: file.downloads }, "File replaced. Everyone who bought it now gets this version.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
      setProgress(null);
    }
  };

  return (
    <div style={FORM}>
      <div style={FIELDS}>
        <swell-input label="Name" hint="What buyers see" value={name} oninput={(event) => setName(event.target.value)} />
        <swell-input label="Version" optional="optional" placeholder="2.1" value={version} oninput={(event) => setVersion(event.target.value)} />
        {product.variants.length > 0 && (
          <swell-select label="Included with" value={variant || "all"} onchange={(event) => setVariant(event.target.value === "all" ? "" : event.target.value)}>
            <swell-select-option value="all">Every variant</swell-select-option>
            {product.variants.map((option) => (
              <swell-select-option key={option.id} value={option.id}>
                Only {option.name}
              </swell-select-option>
            ))}
          </swell-select>
        )}
      </div>
      {isLink ? (
        <swell-input type="url" label="Link" placeholder="https://" value={url} oninput={(event) => setUrl(event.target.value)} />
      ) : (
        <div style={{ display: "grid", gap: "6px" }}>
          <div style={ROW}>
            <span style={{ overflowWrap: "anywhere" }}>
              {file.filename}
              <span style={{ color: MUTED }}> · {formatSize(file.size)}</span>
            </span>
            <input
              ref={picker}
              type="file"
              style={{ display: "none" }}
              onChange={(event) => {
                replace(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
            <Btn size="small" variant="secondary" loading={busy === "replace"} onClick={() => picker.current?.click()}>
              Replace file
            </Btn>
          </div>
          {progress !== null && <Progress value={progress} label="Uploading the new file" />}
        </div>
      )}
      {error && <swell-status type="danger">{error}</swell-status>}
      <div style={ROW}>
        <Btn size="small" disabled={!ready || busy === "replace"} loading={busy === "save"} onClick={save}>
          Save
        </Btn>
        <Btn size="small" variant="secondary" appearance="plain" onClick={onClose}>
          Cancel
        </Btn>
      </div>
    </div>
  );
}

// A link to another site (Dropbox, Vimeo, Notion): needs no file storage
function LinkForm({ productId, call, onAdded, onClose }: { productId: string; call: Call; onAdded: (saved: Saved) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const add = async () => {
    setBusy(true);
    setError("");
    try {
      onAdded(await call("/files", { json: { product_id: productId, name, url } }));
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <div style={FORM} data-link tabIndex={-1}>
      <div style={FIELDS}>
        <swell-input label="Name" hint="What buyers see" value={name} oninput={(event) => setName(event.target.value)} />
        <swell-input type="url" label="Link" placeholder="https://" hint="Dropbox, Google Drive, Vimeo, Notion or any other https address" value={url} oninput={(event) => setUrl(event.target.value)} />
      </div>
      {error && <swell-status type="danger">{error}</swell-status>}
      <div style={ROW}>
        <Btn size="small" disabled={!name.trim() || !/^https:\/\/\S+/i.test(url.trim())} loading={busy} onClick={add}>
          Add link
        </Btn>
        <Btn size="small" variant="secondary" appearance="plain" onClick={onClose}>
          Cancel
        </Btn>
      </div>
    </div>
  );
}

// Tells everyone with access to the product that there is something new. The route is a file's, so it is sent to
// one of the product's files; the email is about the product.
function EmailBuyers({ productId, fileId, call }: { productId: string; fileId: string; call: Call }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ type: "success" | "danger"; text: string } | null>(null);

  // The button and the form take each other's place, and the focus goes along: to the whole form, whose first field comes
  // next, since the kit may not have drawn the field yet
  const box = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const show = (form: boolean) => {
    focused.current = document.hasFocus() && box.current!.contains(document.activeElement);
    setOpen(form);
  };
  useEffect(() => {
    if (focused.current) (open ? box.current : box.current!.querySelector<HTMLElement>("swell-button"))?.focus();
    focused.current = false;
  }, [open]);

  const send = async () => {
    setBusy(true);
    setResult(null);
    try {
      await call(`/files/${fileId}`, { json: { action: "email_buyers", product_id: productId, message: text, reset_counts: reset } });
      setText("");
      setReset(false);
      show(false);
      setResult({ type: "success", text: "Emails are on their way to everyone with access to this product." });
    } catch (e) {
      setResult({ type: "danger", text: message(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} tabIndex={-1} style={{ display: "grid", gap: "12px", ...(open || result ? { flex: "1 1 100%" } : {}) }}>
      {result && <swell-status type={result.type}>{result.text}</swell-status>}
      {!open ? (
        <div>
          <Btn size="small" variant="secondary" onClick={() => show(true)}>
            Email past buyers…
          </Btn>
        </div>
      ) : (
        <>
          <swell-textarea
            label="Message to past buyers"
            optional="optional"
            hint="Everyone with access to this product gets an email linking to their downloads, which already has the latest files."
            placeholder="What changed"
            rows={2}
            value={text}
            oninput={(event) => setText(event.target.value)}
          />
          <swell-checkbox label="Give buyers their full downloads again" checked={reset} onchange={(event) => setReset(event.target.checked)} />
          <div style={ROW}>
            <Btn size="small" loading={busy} onClick={send}>
              Send
            </Btn>
            <Btn size="small" variant="secondary" appearance="plain" onClick={() => show(false)}>
              Cancel
            </Btn>
          </div>
        </>
      )}
    </div>
  );
}
