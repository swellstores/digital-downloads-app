import { h, type ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { callWith, type Call } from "../../frontend/lib/upload";

// What the app's fields on the dashboard's own pages share: the product page's file manager, and the download
// summaries on the order and customer pages. They run in a frame with the Swell UI kit loaded, so everything is a
// kit element or inline-styled markup using the kit's CSS variables (which follow the dashboard's theme).

export const MUTED = "var(--swell-color-muted)";
export const LINE = "1px solid var(--swell-color-border)";

export const ROW = { display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" };
export const LIST = { listStyle: "none", margin: 0, padding: 0 };

export const ROOT = { display: "grid", gap: "12px", fontFamily: "var(--swell-font-family, system-ui, sans-serif)", fontSize: "13px" };

// swell-button with a click handler. Swell UI's Preact types (0.1.3) declare no onclick for its elements, though the
// element is a normal clickable element, so the button is created without JSX typing.
export function Btn({ onClick, children, ...rest }: { onClick?: () => void; children?: ComponentChildren; [attr: string]: unknown }) {
  return h("swell-button", { ...rest, onClick }, children);
}

// The app's admin routes, called with the frame's fetch: it adds the token naming the signed-in store user
export function useCall(fetchFn: typeof fetch): Call {
  return useMemo(() => callWith(fetchFn), [fetchFn]);
}

// Loads `path` (null: nothing to load yet). reload() reads it again.
export function useLoad<T>(call: Call, path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let live = true;
    call(path).then(
      (loaded) => {
        if (!live) return;
        setData(loaded as T);
        setError("");
      },
      (e) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [call, path, tick]);
  return { data, setData, error, reload: () => setTick((t) => t + 1) };
}

// How access reads in the dashboard, as on the app's Buyers page: the access's own status, then what the order or
// the calendar did to it
const ACCESS: Record<string, [string, "success" | "warning" | "danger" | undefined]> = {
  active: ["Active", "success"],
  limit: ["Downloads used up", "warning"],
  suspended: ["Paused", "warning"],
  ended: ["Subscription ended", undefined],
  expired: ["Expired", undefined],
  revoked: ["Revoked", "danger"],
  canceled: ["Order canceled", "danger"],
  refunded: ["Refunded", "danger"],
};

export function AccessBadge({ item }: { item: AccessItem }) {
  const usedUp = item.status === "active" && item.files.length > 0 && item.files.every((file) => file.downloads_left === 0);
  const [label, type] = ACCESS[usedUp ? "limit" : item.status] ?? [item.status, undefined];
  return (
    <swell-badge size="small" type={type}>
      {label}
    </swell-badge>
  );
}

const LINK_GLYPH = (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6.8 9.2a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.7.7" />
    <path d="M9.2 6.8a3 3 0 0 0-4.2 0L2.8 9a3 3 0 0 0 4.2 4.2l.7-.7" />
  </svg>
);

// A small tile naming a file's type (PDF, ZIP), or a link glyph: what kind of thing a row is, at a glance
export function Tile({ type, link }: { type?: string; link?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "32px",
        height: "32px",
        border: LINE,
        borderRadius: "var(--swell-border-small-radius, 6px)",
        background: "var(--swell-color-secondary-background)",
        color: "color-mix(in srgb, var(--swell-color-muted) 70%, var(--swell-color-foreground))",
        fontSize: "10px",
        fontWeight: 600,
        letterSpacing: "0.02em",
      }}
    >
      {link ? LINK_GLYPH : (type || "FILE").slice(0, 4)}
    </span>
  );
}

// A bar for an upload in progress; `value` is 0 to 1
export function Progress({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={{ display: "block", height: "4px", borderRadius: "2px", background: "var(--swell-color-border)", overflow: "hidden" }}>
      <span style={{ display: "block", height: "100%", width: `${percent}%`, background: "var(--swell-color-accent)" }} />
    </span>
  );
}

// "Manage in Digital downloads": the app's own page for what a field only shows, in a new tab (the field's frame
// can't move the dashboard)
export function ManageLink({ href }: { href: string }) {
  return (
    <div>
      <swell-link href={href} target="_blank" rel="noreferrer">
        Manage in Digital downloads
      </swell-link>
    </div>
  );
}

// The merchant's own locale and time zone: these fields render in the browser only
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDate(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DAY.format(date);
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

const UNITS = ["KB", "MB", "GB", "TB"];

// 48234496 → "46 MB"
export function formatSize(bytes?: number | null) {
  if (!bytes || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
}

// One digital order item, as the app's order and customer routes answer it (frontend/lib/summary.ts, which can't be
// imported here: it loads the server's code)
export interface AccessItem {
  id: string;
  product: string;
  variant: string | null;
  order_id: string;
  order_number: string | null;
  status: string;
  date_expires: string | null;
  date_last_download: string | null;
  date_consent?: string | null;
  files: { id: string; name: string; kind: "file" | "link"; version: string | null; downloads_used: number; downloads_left: number | null; date_last_download: string | null }[];
  keys: { key: string; status: string; devices_used: number; device_limit: number | null }[];
}

// "Access until Dec 3, 2026", or when it ended
export function accessEnd(item: AccessItem) {
  // Kept for a dispute: the buyer asked for immediate access and gave up their 14-day right to cancel
  const agreed = item.date_consent ? ` · Agreed to immediate access ${formatDate(item.date_consent)}` : "";
  if (!item.date_expires) return `No end date${agreed}`;
  return `${new Date(item.date_expires) <= new Date() ? "Access ended" : "Access until"} ${formatDate(item.date_expires)}${agreed}`;
}

// An item's license keys, each with the devices it is active on
export function KeyList({ keys }: { keys: AccessItem["keys"] }) {
  if (!keys.length) return null;
  return (
    <ul style={{ ...LIST, display: "grid", gap: "4px" }}>
      {keys.map((key) => (
        <li key={key.key} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <code style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "12.5px", overflowWrap: "anywhere" }}>{key.key}</code>
          <span style={{ color: MUTED }}>{key.device_limit ? `${key.devices_used} of ${plural(key.device_limit, "device")} used` : `${plural(key.devices_used, "device")}, no limit`}</span>
          {key.status === "revoked" && (
            <swell-badge size="small" type="danger">
              Revoked
            </swell-badge>
          )}
        </li>
      ))}
    </ul>
  );
}
