"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseCsv, toCsv } from "@/lib/csv";
import { swap } from "@/lib/focus";
import type { BuyerRow, ImportResult, OrdersBatch, OrdersCount, ProductMatches } from "@/lib/import-types";
import type { ProductOption } from "@/lib/types";
import { number, plural } from "./bits";
import { K } from "./kit";
import { ProductPicker } from "./product-picker";
import { api, useToast } from "./shell";

const BATCH = 10;
const SAMPLE = toCsv([
  ["email", "product", "date", "name", "license key"],
  ["maya@example.com", "BH-PRESETS", "2026-03-14", "Maya Okafor", ""],
  ["jonas@example.com", "Pixel Plugin for WordPress", "2025-11-02", "Jonas Lindqvist", "7KQ2M-XW9PD-3HT8N-R4VBC"],
]);

interface Parsed {
  name: string;
  rows: { line: number; email: string; product: string; date: string; name: string; key: string }[];
  // Rows left out, and why
  skipped: { line: number; reason: string }[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Finds the file's columns by their headers, whatever platform wrote them ("Purchase Email", "Item Name", "SKU"…)
function readBuyers(name: string, text: string): Parsed | string {
  const table = parseCsv(text);
  if (table.length < 2) return "That file has no rows. It needs a header row and one row per buyer.";
  const head = table[0].map((cell) => cell.trim().toLowerCase());
  const find = (...tests: RegExp[]) => {
    for (const test of tests) {
      const at = head.findIndex((cell) => test.test(cell));
      if (at >= 0) return at;
    }
    return -1;
  };
  const email = find(/e-?mail/);
  const product = find(/^sku$/, /sku/, /^product$/, /product|item|title/);
  if (email < 0 || product < 0) return "The file needs a column for the buyer's email and one for the product (its SKU or name).";
  const date = find(/date|purchased|created|time/);
  const person = head.findIndex((cell, i) => i !== product && /name|customer|buyer/.test(cell) && !/product|item|e-?mail/.test(cell));
  const key = find(/licen[sc]e|serial|\bkey\b/);
  const parsed: Parsed = { name, rows: [], skipped: [] };
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const row = {
      line,
      email: (cells[email] ?? "").trim().toLowerCase(),
      product: (cells[product] ?? "").trim(),
      date: date >= 0 ? (cells[date] ?? "").trim() : "",
      name: person >= 0 ? (cells[person] ?? "").trim() : "",
      key: key >= 0 ? (cells[key] ?? "").trim() : "",
    };
    if (!EMAIL.test(row.email)) parsed.skipped.push({ line, reason: row.email ? `“${row.email}” isn't an email address` : "No email address" });
    else if (!row.product) parsed.skipped.push({ line, reason: "No product" });
    else parsed.rows.push(row);
  });
  return parsed;
}

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total ? Math.min(Math.round((done / total) * 100), 100) : 0;
  return (
    <div>
      <span className="track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </span>
      <p className="hint tabular" tabIndex={-1} aria-live="polite">
        {label}: {number(done)} of {number(total)}. Keep this page open.
      </p>
    </div>
  );
}

// Orders that "Migrate to Swell" brought over: they are history, so nothing was sent for them
function MigratedOrders({ count }: { count: OrdersCount }) {
  const toast = useToast();
  const router = useRouter();
  const [email, setEmail] = useState(false);
  // after: where to go on from when it stopped with an error
  const [run, setRun] = useState<{ checked: number; granted: number; done: boolean; after?: string | null; error?: string } | null>(null);
  const waiting = Math.max(count.orders - count.with_access, 0);
  const body = useRef<HTMLDivElement>(null);
  // The run's line, Continue, or how it ended: each takes the place of the one before it, and the focus
  const show = (next: typeof run) =>
    swap(
      () => setRun(next),
      () => body.current?.querySelector('.btn, [tabindex="-1"]'),
    );

  const start = async () => {
    let { after = null, checked, granted } = run ?? { checked: 0, granted: 0 };
    show({ checked, granted, done: false });
    try {
      do {
        const batch: OrdersBatch = await api<OrdersBatch>("/import/orders", { after, email });
        checked += batch.checked;
        granted += batch.granted;
        after = batch.next;
        show({ checked, granted, done: !after });
      } while (after);
      toast(granted ? `${plural(granted, "order")} now ${granted === 1 ? "has its" : "have their"} downloads.` : "Every order already had its downloads.");
      router.refresh();
    } catch (error) {
      show({ checked, granted, done: false, after, error: (error as Error).message });
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Orders from Migrate to Swell</h2>
          <p className="card-sub">Orders you brought over are history, so their buyers got no downloads. Give them access here.</p>
        </div>
      </div>
      <div className="card-body stack" ref={body}>
        {!count.orders ? (
          <p className="muted">No paid orders include a product with files or license keys yet. Add your files first, then come back.</p>
        ) : (
          <>
            <p>
              <span className="strong">{plural(count.orders, "paid order")}</span> {count.orders === 1 ? "includes" : "include"} your digital products.{" "}
              {waiting ? `${plural(waiting, "order")} ${waiting === 1 ? "has" : "have"} no downloads yet.` : "Every one has its downloads."}
            </p>
            {waiting > 0 && !run && (
              <>
                <K
                  as="swell-checkbox"
                  label="Email each buyer their downloads"
                  hint="Left off, buyers get access quietly and can ask for their links on your store."
                  checked={email || undefined}
                  on={{ change: (e) => setEmail(e.currentTarget.checked) }}
                />
                <div>
                  <K as="swell-button" onClick={start}>
                    Give access to {plural(waiting, "order")}
                  </K>
                </div>
              </>
            )}
            {run && !run.done && !run.error && <Progress done={run.checked} total={count.orders} label="Orders checked" />}
            {run?.error && (
              <div className="callout danger" role="alert">
                <span>
                  <span className="strong">
                    Stopped after {number(run.checked)} of {plural(count.orders, "order")}.
                  </span>{" "}
                  {run.error}
                </span>
                <button type="button" className="btn" onClick={start}>
                  Continue
                </button>
              </div>
            )}
            {run?.done && (
              <div className="callout ok" role="status" tabIndex={-1}>
                <span>
                  Checked {plural(run.checked, "order")}. <span className="strong">{plural(run.granted, "order")}</span> got {run.granted === 1 ? "its" : "their"} downloads.
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// Buyers from a platform Migrate to Swell doesn't read, from a CSV file
function CsvBuyers() {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Parsed | null>(null);
  const [problem, setProblem] = useState("");
  const [matches, setMatches] = useState<Record<string, ProductOption | null> | null>(null);
  const [email, setEmail] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  // stopped: the error that ended the run before its last row
  const [result, setResult] = useState<(ImportResult & { stopped?: string }) | null>(null);
  const body = useRef<HTMLDivElement>(null);
  // A step whose button goes: the focus goes to what takes its place
  const show = (change: () => void, next: string) => swap(change, () => body.current?.querySelector(next));

  const choose = async (picked: File | undefined) => {
    if (!picked) return;
    setResult(null);
    setMatches(null);
    setFile(null);
    const parsed = readBuyers(picked.name, await picked.text());
    if (typeof parsed === "string") return setProblem(parsed);
    show(() => (setProblem(""), setFile(parsed)), "[tabindex]");
    try {
      const found = await api<{ matches: ProductMatches }>("/import/buyers", { action: "match", products: [...new Set(parsed.rows.map((r) => r.product))] });
      setMatches(found.matches);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const texts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of file?.rows ?? []) counts.set(row.product, (counts.get(row.product) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [file]);
  const ready = (file?.rows ?? []).filter((row) => matches?.[row.product]);

  const start = async () => {
    const rows: BuyerRow[] = ready.map((row) => ({ line: row.line, email: row.email, name: row.name, product_id: matches![row.product]!.id, date: row.date || null, key: row.key || null }));
    const total: ImportResult = { added: 0, kept: 0, failed: [] };
    show(() => (setResult(null), setProgress(0)), ".hint[tabindex]");
    const end = (how: typeof result) => show(() => (setResult(how), setProgress(null)), ".callout[tabindex]");
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = await api<ImportResult>("/import/buyers", { action: "run", rows: rows.slice(i, i + BATCH), email });
        total.added += batch.added;
        total.kept += batch.kept;
        total.failed.push(...batch.failed);
        setProgress(Math.min(i + BATCH, rows.length));
      }
      end(total);
      toast(`${plural(total.added, "buyer")} imported.`);
    } catch (error) {
      end({ ...total, stopped: (error as Error).message });
    }
  };

  const download = (name: string, text: string) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Buyers from another platform</h2>
          <p className="card-sub">From Gumroad, Payhip, SendOwl, Sky Pilot, Lemon Squeezy or anywhere else that exports a CSV file.</p>
        </div>
      </div>
      <div className="card-body stack" ref={body}>
        <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => (choose(e.currentTarget.files?.[0]), (e.currentTarget.value = ""))} />
        {!file && (
          <>
            <p>
              Each buyer gets a paid order in your store&apos;s history and the downloads of the product they bought. No one is charged, and no order emails go out. Importing
              the same file twice adds nothing.
            </p>
            <dl className="facts columns">
              <dt>email</dt>
              <dd>The buyer&apos;s email address</dd>
              <dt>product</dt>
              <dd>The product&apos;s SKU, or its name as it is in your store</dd>
              <dt>date</dt>
              <dd>
                When they bought it <span className="muted">· optional</span>
              </dd>
              <dt>name</dt>
              <dd>
                The buyer&apos;s name <span className="muted">· optional</span>
              </dd>
              <dt>license key</dt>
              <dd>
                A key they already have, which keeps working <span className="muted">· optional</span>
              </dd>
            </dl>
            <div className="row">
              <K as="swell-button" onClick={() => input.current?.click()}>
                Choose a CSV file
              </K>
              <button type="button" className="linklike" onClick={() => download("buyers-sample.csv", SAMPLE)}>
                Download a sample file
              </button>
            </div>
          </>
        )}
        {problem && (
          <div className="callout danger" role="alert">
            <span>{problem}</span>
          </div>
        )}

        {file && (
          <>
            <div className="row spread">
              <span tabIndex={-1}>
                <span className="strong">{file.name}</span> <span className="muted">· {plural(file.rows.length, "buyer")}</span>
              </span>
              {progress === null && (
                <button type="button" className="linklike" onClick={() => show(() => (setFile(null), setMatches(null), setResult(null)), "swell-button")}>
                  Choose another file
                </button>
              )}
            </div>
            {!matches && !problem && <span className="sk" style={{ height: 64 }} />}
            {matches && (
              <div className="card" inert={progress !== null}>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th className="half">Product in your file</th>
                      <th className="num hide-s">Buyers</th>
                      <th className="half">Product in your store</th>
                    </tr>
                  </thead>
                  <tbody>
                    {texts.map(([text, count]) => (
                      <tr key={text}>
                        <td className="half">
                          {text}
                          <span className="at-s muted small">{plural(count, "buyer")}</span>
                        </td>
                        <td className="num hide-s">{number(count)}</td>
                        <td className="half">
                          <ProductPicker compact value={matches[text] ?? null} onChange={(product) => (setMatches({ ...matches, [text]: product }), setResult(null))} label={`Product for ${text}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {matches && (file.skipped.length > 0 || ready.length < file.rows.length) && (
              <div className="callout warn">
                <span>
                  {ready.length < file.rows.length && `${plural(file.rows.length - ready.length, "buyer")} won't be imported until their product is chosen above. `}
                  {file.skipped.length > 0 && (
                    <>
                      {plural(file.skipped.length, "row")} {file.skipped.length === 1 ? "is" : "are"} left out (line {file.skipped[0].line}: {file.skipped[0].reason}
                      {file.skipped.length > 1 ? ", and others" : ""}).
                    </>
                  )}
                </span>
              </div>
            )}
            {result && (
              <div className={`callout ${result.stopped ? "danger" : result.failed.length ? "warn" : "ok"}`} role="status" tabIndex={-1}>
                <span>
                  <span className="strong">
                    {result.stopped ? "Stopped before the end. " : ""}
                    {plural(result.added, "buyer")} imported.
                  </span>
                  {result.kept > 0 && ` ${plural(result.kept, "buyer")} ${result.kept === 1 ? "was" : "were"} already here.`}
                  {result.failed.length > 0 && ` ${plural(result.failed.length, "row")} couldn't be imported.`}
                  {result.stopped && ` ${result.stopped} Importing again skips the buyers already here.`}
                </span>
                {result.failed.length > 0 && (
                  <button type="button" className="btn" onClick={() => download("not-imported.csv", toCsv([["line", "reason"], ...result.failed.map((f) => [f.line, f.reason])]))}>
                    Download the list
                  </button>
                )}
              </div>
            )}
            {matches && (!result || result.stopped) && progress === null && (
              <>
                <K
                  as="swell-checkbox"
                  label="Email each buyer their downloads"
                  hint="A “Your downloads are ready” email with their link. Left off, they can ask for it on your store."
                  checked={email || undefined}
                  on={{ change: (e) => setEmail(e.currentTarget.checked) }}
                />
                <div>
                  <K as="swell-button" disabled={!ready.length || undefined} onClick={start}>
                    Import {plural(ready.length, "buyer")}
                  </K>
                </div>
              </>
            )}
            {progress !== null && <Progress done={progress} total={ready.length} label="Buyers imported" />}
          </>
        )}
      </div>
    </div>
  );
}

export default function Import({ count }: { count: OrdersCount }) {
  return (
    <div className="grid narrow">
      <CsvBuyers />
      <MigratedOrders count={count} />
    </div>
  );
}
