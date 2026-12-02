// Small display pieces with no behavior, used by server and client components alike.

export type Tone = "ok" | "warn" | "danger" | "";

export function Badge({ tone = "", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

// How access reads in the dashboard: the grant's own status, then what the order or the calendar did to it
const ACCESS: Record<string, [string, Tone]> = {
  active: ["Active", "ok"],
  limit: ["Downloads used up", "warn"],
  suspended: ["Paused", "warn"],
  ended: ["Subscription ended", ""],
  expired: ["Expired", ""],
  revoked: ["Revoked", "danger"],
  canceled: ["Order canceled", "danger"],
  refunded: ["Refunded", "danger"],
};

export function AccessBadge({ status }: { status: string }) {
  const [label, tone] = ACCESS[status] ?? [status, ""];
  return <Badge tone={tone}>{label}</Badge>;
}

const KEY: Record<string, [string, Tone]> = {
  available: ["Available", ""],
  assigned: ["Sold", "ok"],
  revoked: ["Revoked", "danger"],
  expired: ["Expired", ""],
};

export function KeyBadge({ status }: { status: string }) {
  const [label, tone] = KEY[status] ?? [status, ""];
  return <Badge tone={tone}>{label}</Badge>;
}

// Dates are formatted in UTC with a fixed locale, so the server's HTML and the browser's agree
const DAY = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const MINUTE = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function formatDate(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DAY.format(date);
}

export function formatDateTime(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${MINUTE.format(date)} UTC`;
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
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

// PDF, ZIP, MP4… from a file name; "" when it has no usable extension
export function fileType(name?: string | null) {
  const ext = name?.includes(".") ? name.split(".").pop() : "";
  return ext && ext.length <= 10 && /^[a-z0-9]+$/i.test(ext) ? ext.toUpperCase() : "";
}

// A small tile naming a file's type, or a link glyph: what kind of thing a row is, at a glance
export function FileTile({ type, link }: { type?: string; link?: boolean }) {
  return (
    <span className={`tile${link ? " link" : ""}`} aria-hidden="true">
      {link ? (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6.8 9.2a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.7.7" />
          <path d="M9.2 6.8a3 3 0 0 0-4.2 0L2.8 9a3 3 0 0 0 4.2 4.2l.7-.7" />
        </svg>
      ) : (
        (type || "FILE").slice(0, 4)
      )}
    </span>
  );
}

export function Thumb({ src }: { src?: string | null }) {
  return src ? <img className="thumb" src={src} alt="" loading="lazy" /> : <span className="thumb" aria-hidden="true" />;
}

// An email address, split at the @: Cloudflare rewrites whole addresses it finds in a page's HTML, which React then
// doesn't recognize. It reads and copies as one address.
export function Email({ value }: { value?: string | null }) {
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at < 1) return <>{value}</>;
  return (
    <>
      {value.slice(0, at)}
      <span>@</span>
      {value.slice(at + 1)}
    </>
  );
}

export function NotConnected() {
  return (
    <div className="card empty">
      <h3>Open Digital Downloads from your Swell dashboard</h3>
      <p className="muted">This page shows your store&apos;s files and buyers, so it only works for a signed-in store user. Go to Products › Digital downloads.</p>
    </div>
  );
}
