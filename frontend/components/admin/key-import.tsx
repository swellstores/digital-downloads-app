"use client";

import { useMemo, useRef, useState } from "react";
import { parseCsv } from "@/lib/csv";
import { swap } from "@/lib/focus";
import { IMPORT_BATCH, type ImportResult, type KeyProduct } from "@/lib/key-types";
import type { ProductOption } from "@/lib/types";
import { number, plural } from "./bits";
import { Drawer, Field } from "./drawer";
import { K } from "./kit";
import { normalizeKey as lookup } from "../../../functions/lib/key-text";
import { ProductPicker } from "./product-picker";
import { api, useToast } from "./shell";

// The first column of each line, once each
function readKeys(text: string) {
  const seen = new Set<string>();
  const keys: string[] = [];
  let repeats = 0;
  for (const row of parseCsv(text)) {
    const key = row[0].trim();
    if (!key) continue;
    if (seen.has(lookup(key))) repeats++;
    else {
      seen.add(lookup(key));
      keys.push(key);
    }
  }
  return { keys, repeats };
}

// A file's first line is a column heading, not a key, when it reads like words: no digit, and lower-case letters,
// a space, or too short for a key ("Key", "License key", "CODE")
const isHeading = (cell: string) => !/\d/.test(cell) && (/[a-z\s]/.test(cell) || cell.length < 8);

// Importing keys to sell: choose the product, paste the keys or choose a file, and they are sent a batch at a time
// with their progress. Keys that are already there are skipped, so importing the same list again is safe.
export default function KeyImport({
  product: preset,
  products,
  complete,
  onClose,
  onDone,
}: {
  product: ProductOption | null;
  // The products with keys turned on, to say when the chosen one doesn't sell imported keys
  products: KeyProduct[];
  // `products` is all of them
  complete: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [product, setProduct] = useState<ProductOption | null>(preset);
  const [variant, setVariant] = useState("");
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  const told = useRef<HTMLDivElement>(null);
  const { keys, repeats } = useMemo(() => readKeys(text), [text]);
  const running = sent !== null;

  const known = products.find((p) => p.id === product?.id);
  // Importing still works: the keys wait until the product sells imported keys
  let note = "";
  if (known && !known.imported) note = "This product generates a key for each purchase. Switch it to imported keys on the product's Digital delivery tab.";
  else if (product && !known && complete) note = "This product doesn't give buyers a license key yet. Turn on “Give buyers a license key”, with imported keys, on the product's Digital delivery tab.";

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    const cells = parseCsv(await file.text())
      .map((row) => row[0].trim())
      .filter(Boolean);
    const heading = cells.length > 1 && isHeading(cells[0]) ? cells.shift() : "";
    setText(cells.join("\n"));
    setFileNote(`Read from ${file.name}${heading ? `, without its heading “${heading}”` : ""}.`);
  };

  const start = async () => {
    const total: ImportResult = { imported: 0, skipped: 0, left: 0 };
    setSent(0);
    try {
      for (let at = 0; at < keys.length && !closed.current; at += IMPORT_BATCH) {
        const answer = await api<ImportResult>("/keys/import", { product_id: product!.id, variant_id: variant || null, keys: keys.slice(at, at + IMPORT_BATCH) });
        total.imported += answer.imported;
        total.skipped += answer.skipped;
        total.left = answer.left;
        setSent(Math.min(at + IMPORT_BATCH, keys.length));
      }
      swap(
        () => setResult(total),
        () => told.current,
      );
    } catch (error) {
      const message = (error as Error).message;
      toast(total.imported ? `Stopped after ${plural(total.imported, "key")}: ${message} Import again to add the rest; keys already there are skipped.` : message, "danger");
    } finally {
      setSent(null);
      if (total.imported) onDone();
    }
  };

  // Batches already sent stay imported; the rest isn't sent
  const close = () => {
    closed.current = true;
    onClose();
  };

  return (
    <Drawer
      label="Import keys"
      title="Import keys"
      sub="Keys you already have. Each purchase gets one, until they run out."
      onClose={close}
      foot={
        <div className="row spread">
          <span className="muted tabular" aria-live="polite">
            {running && `${number(sent)} of ${number(keys.length)} imported`}
          </span>
          <span className="row">
            {result ? (
              <K as="swell-button" onClick={close}>
                Done
              </K>
            ) : (
              <>
                <K as="swell-button" variant="secondary" onClick={close}>
                  {running ? "Stop" : "Cancel"}
                </K>
                <K as="swell-button" disabled={!product || !keys.length || undefined} loading={running || undefined} onClick={start}>
                  {running ? "Importing" : keys.length ? `Import ${plural(keys.length, "key")}` : "Import"}
                </K>
              </>
            )}
          </span>
        </div>
      }
    >
      {result ? (
        <div className="callout ok" role="status" tabIndex={-1} ref={told}>
          <span>
            <span className="strong">Imported {plural(result.imported, "key")}.</span>
            {result.skipped > 0 && ` Skipped ${number(result.skipped)} that ${result.skipped === 1 ? "was" : "were"} already there.`} {number(result.left)} left to sell.
          </span>
        </div>
      ) : (
        <>
          <ProductPicker value={product} onChange={(next) => (setProduct(next), setVariant(""))} />
          {note && (
            <div className="callout">
              <span>{note}</span>
            </div>
          )}
          {product && product.variants.length > 0 && (
            <K as="swell-select" label="Sell these keys with" value={variant || "any"} on={{ change: (e) => setVariant(e.currentTarget.value === "any" ? "" : e.currentTarget.value) }}>
              <K as="swell-select-option" value="any">
                Any variant
              </K>
              {product.variants.map((v) => (
                <K as="swell-select-option" key={v.id} value={v.id}>
                  Only {v.name}
                </K>
              ))}
            </K>
          )}

          <Field
            label="Keys, one per line"
            hint={
              <span aria-live="polite">
                {keys.length ? `${plural(keys.length, "key")} found` : "Paste your keys, or choose a file with the keys in its first column."}
                {repeats > 0 && ` · ${plural(repeats, "repeat")} left out`}
                {fileNote && ` · ${fileNote}`}
              </span>
            }
          >
            <K as="swell-textarea" aria-label="Keys, one per line" rows={8} placeholder={"ABCD-1234-EFGH-5678\nJKLM-9012-NPQR-3456"} value={text} disabled={running || undefined} on={{ input: (e) => (setText(e.currentTarget.value), setFileNote("")) }} />
          </Field>
          <div>
            <input ref={picker} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => (readFile(e.currentTarget.files?.[0]), (e.currentTarget.value = ""))} />
            <K as="swell-button" variant="secondary" disabled={running || undefined} onClick={() => picker.current?.click()}>
              Choose a .csv or .txt file
            </K>
          </div>

          {running && (
            <span className="track" role="progressbar" aria-label="Importing keys" aria-valuemin={0} aria-valuemax={keys.length} aria-valuenow={sent}>
              <span style={{ width: `${keys.length ? (sent / keys.length) * 100 : 0}%` }} />
            </span>
          )}
        </>
      )}
    </Drawer>
  );
}
