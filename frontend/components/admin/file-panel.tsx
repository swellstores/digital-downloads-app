"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FileRow, ProductOption } from "@/lib/types";
import { callWith, uploadFile } from "@/lib/upload";
import { FileTile, formatDate, formatSize, plural, Thumb } from "./bits";
import { Drawer, Field } from "./drawer";
import { K } from "./kit";
import { ProductPicker } from "./product-picker";
import { api, useToast } from "./shell";

type Saved = { file: FileRow; now_digital?: boolean };

// One file or link in a panel over the list: rename it, give it a version, replace the file, tell past buyers, or
// take it off its product. Without `file` it adds a new link.
export default function FilePanel({
  file,
  product: preset,
  productUrl,
  onClose,
  onChanged,
}: {
  file?: FileRow;
  product?: ProductOption | null;
  productUrl: (id: string) => string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const call = useMemo(() => callWith(fetch), []);
  const [row, setRow] = useState<FileRow | undefined>(file);
  const [product, setProduct] = useState<ProductOption | null>(preset ?? null);
  const [name, setName] = useState(file?.name ?? "");
  const [url, setUrl] = useState(file?.url ?? "");
  const [version, setVersion] = useState(file?.version ?? "");
  const [variant, setVariant] = useState(file?.variant_id ?? "");
  const [isPackage, setIsPackage] = useState(Boolean(file?.package));
  const [platform, setPlatform] = useState(file?.platform ?? "");
  const [changelog, setChangelog] = useState(file?.changelog ?? "");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState("");
  const [reset, setReset] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [licensed, setLicensed] = useState(Boolean(file?.package));
  const replaceInput = useRef<HTMLInputElement>(null);

  // The product's variants, for "only for this variant"
  useEffect(() => {
    if (!row || product) return;
    api<{ product: ProductOption; licensed: boolean }>(`/products/${row.product_id}`).then(
      (d) => {
        setProduct(d.product);
        setLicensed((was) => was || d.licensed);
      },
      () => {},
    );
  }, [row, product]);

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
    } catch (error) {
      toast((error as Error).message, "danger");
    } finally {
      setBusy("");
    }
  };

  const save = () =>
    run("save", async () => {
      if (!row) {
        const saved = await api<Saved>("/files", { product_id: product?.id, name, url, version, variant_id: variant || null });
        toast(saved.now_digital ? `Link added. ${product?.name} is now a Digital product: no shipping at checkout.` : "Link added.");
        onChanged();
        return onClose();
      }
      const { file: next } = await api<{ file: FileRow }>(`/files/${row.id}`, {
        action: "update",
        name,
        version,
        variant_id: variant || null,
        ...(row.kind === "link" ? { url } : {}),
        package: isPackage,
        platform,
        changelog,
      });
      setReplaced(replaced || next.version !== row.version || next.url !== row.url);
      setRow(next);
      toast("Saved.");
      onChanged();
    });

  const replace = (picked: File | undefined) => {
    if (!picked || !row) return;
    run("replace", async () => {
      setProgress(0);
      try {
        const saved: Saved = await uploadFile(call, picked, { product_id: row.product_id, replace_id: row.id }, (sent) => setProgress(picked.size ? sent / picked.size : 1));
        setRow({ ...saved.file, downloads: row.downloads });
        setReplaced(true);
        toast("File replaced. Everyone who bought it now gets this version.");
        onChanged();
      } finally {
        setProgress(null);
      }
    });
  };

  const email = () =>
    run("email", async () => {
      await api(`/files/${row!.id}`, { action: "email_buyers", product_id: row!.product_id, message, reset_counts: reset });
      setMessage("");
      setReplaced(false);
      toast("Emails are on their way to everyone with access to this product.");
    });

  const remove = () =>
    run("delete", async () => {
      await api(`/files/${row!.id}`, { action: "delete" });
      toast(`${row!.kind === "file" ? "File" : "Link"} removed from its product.`);
      onChanged();
      onClose();
    });

  const isLink = row ? row.kind === "link" : true;
  const dirty =
    !row ||
    name !== row.name ||
    (version || null) !== row.version ||
    (variant || null) !== row.variant_id ||
    (isLink && url !== (row.url ?? "")) ||
    isPackage !== row.package ||
    (platform || null) !== row.platform ||
    (changelog || null) !== row.changelog;
  const ready = Boolean(name.trim() && (row || product) && (!isLink || /^https:\/\/\S+/i.test(url.trim())));

  return (
    <Drawer
      label={row ? "File" : "Add a link"}
      title={row ? row.name : "Add a link"}
      sub={row ? (row.kind === "file" ? [row.type, formatSize(row.size)].filter(Boolean).join(" · ") : row.type) : "Dropbox, Google Drive, Vimeo, Notion or any other https address"}
      onClose={onClose}
      foot={
        <>
          <K as="swell-button" disabled={!dirty || !ready || undefined} loading={busy === "save" || undefined} onClick={save}>
            {row ? "Save" : "Add link"}
          </K>
          <K as="swell-button" variant="secondary" onClick={onClose}>
            {row ? "Close" : "Cancel"}
          </K>
          <span className="grow" />
          {row &&
            (removing ? (
              <>
                <span className="muted small">Buyers lose it at once.</span>
                <K as="swell-button" variant="destructive" loading={busy === "delete" || undefined} onClick={remove}>
                  Remove
                </K>
              </>
            ) : (
              <K as="swell-button" variant="destructive" appearance="plain" onClick={() => setRemoving(true)}>
                Remove…
              </K>
            ))}
        </>
      }
    >
      {row ? (
        <div>
          <div className="section-label">Product</div>
          <div className="picked">
            <Thumb src={row.product?.image} />
            <span className="grow ellipsis strong">{row.product?.name ?? "Deleted product"}</span>
            {row.product && (
              <a className="linklike small" href={productUrl(row.product.id)} target="_blank" rel="noreferrer">
                Open product
              </a>
            )}
          </div>
        </div>
      ) : (
        <ProductPicker value={product} onChange={setProduct} />
      )}

      <K as="swell-input" label="Name" hint="What buyers see" value={name} on={{ input: (e) => setName(e.currentTarget.value) }} />
      {isLink && <K as="swell-input" type="url" label="Link" placeholder="https://" value={url} on={{ input: (e) => setUrl(e.currentTarget.value) }} />}

      {row?.kind === "file" && (
        <Field label="File" hint="Replacing keeps the same entry, so everyone who already bought it gets the new version.">
          <div className="picked">
            <FileTile type={row.type} />
            <span className="grow ellipsis">
              {row.filename}
              <span className="muted"> · {formatSize(row.size)}</span>
            </span>
            <input ref={replaceInput} type="file" hidden onChange={(e) => (replace(e.currentTarget.files?.[0]), (e.currentTarget.value = ""))} />
            <K as="swell-button" size="small" variant="secondary" loading={busy === "replace" || undefined} onClick={() => replaceInput.current?.click()}>
              Replace file
            </K>
          </div>
          {progress !== null && (
            <span className="track" style={{ marginTop: 8 }} role="progressbar" aria-label="Uploading the new file" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <span className="fill accent" style={{ width: `${progress * 100}%` }} />
            </span>
          )}
        </Field>
      )}

      <div className="field-row">
        <K as="swell-input" label="Version" optional="optional" placeholder="2.1" value={version} on={{ input: (e) => setVersion(e.currentTarget.value) }} />
        {product && product.variants.length > 0 && (
          <K as="swell-select" label="Included with" value={variant || "all"} on={{ change: (e) => setVariant(e.currentTarget.value === "all" ? "" : e.currentTarget.value) }}>
            <K as="swell-select-option" value="all">
              Every variant
            </K>
            {product.variants.map((v) => (
              <K as="swell-select-option" key={v.id} value={v.id}>
                Only {v.name}
              </K>
            ))}
          </K>
        )}
      </div>

      {/* Only for products that sell license keys: for everyone else it would be noise */}
      {row && row.kind === "file" && licensed && (
        <div className="stack">
          <K
            as="swell-checkbox"
            label="This is a software package"
            hint="Your software's update check offers the newest package to buyers with a working license key."
            checked={isPackage || undefined}
            on={{ change: (e) => setIsPackage(e.currentTarget.checked) }}
          />
          {isPackage && (
            <>
              <K as="swell-input" label="Platform" optional="optional" placeholder="wordpress, mac, windows" value={platform} on={{ input: (e) => setPlatform(e.currentTarget.value) }} />
              <K as="swell-textarea" label="What changed in this version" optional="optional" rows={3} value={changelog} on={{ input: (e) => setChangelog(e.currentTarget.value) }} />
            </>
          )}
        </div>
      )}

      {row && (
        <div className={`callout${replaced ? " on" : ""}`}>
          <div className="strong">{replaced ? "Tell past buyers about the new version" : "Email past buyers"}</div>
          <p className="muted">Everyone with access to this product gets an email linking to their downloads, which already has the latest files.</p>
          <K as="swell-textarea" aria-label="Message to buyers" placeholder="Optional: what changed" rows={2} value={message} on={{ input: (e) => setMessage(e.currentTarget.value) }} />
          <K as="swell-checkbox" label="Give buyers their full number of downloads again" checked={reset || undefined} on={{ change: (e) => setReset(e.currentTarget.checked) }} />
          <div>
            <K as="swell-button" variant="secondary" loading={busy === "email" || undefined} onClick={email}>
              Email past buyers
            </K>
          </div>
        </div>
      )}

      {row && (
        <dl className="facts">
          <dt>Downloads</dt>
          <dd>{plural(row.downloads, "download")} in the last 30 days</dd>
          <dt>Updated</dt>
          <dd>{formatDate(row.date_updated) || "–"}</dd>
        </dl>
      )}
    </Drawer>
  );
}
