import { DENIAL_MESSAGES } from "./access";
import type { ItemView } from "./grants";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", { dateStyle: "medium" });
}

const STYLES = `
:root{--bg:#f6f6f4;--card:#fff;--text:#1d1d1b;--muted:#63635e;--line:#e4e4df;--accent:#1d1d1b;--accent-text:#fff;--notice:#fff4e5;--notice-text:#6b4200;--ok:#e7f6ec;--ok-text:#0c5c2e}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1f1f1d;--text:#f0f0ec;--muted:#a3a39c;--line:#33332f;--accent:#f0f0ec;--accent-text:#141413;--notice:#3a2c12;--notice-text:#f5d08a;--ok:#12301f;--ok-text:#9be0b4}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:640px;margin:0 auto;padding:40px 16px 64px}
h1{font-size:24px;line-height:1.25;margin:0 0 4px}
.sub{color:var(--muted);margin:0 0 24px}
.item{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:16px}
h2{font-size:18px;margin:0}
.variant{color:var(--muted);font-weight:400;margin-left:8px}
.meta{color:var(--muted);font-size:14px;margin:4px 0 0}
.notice{background:var(--notice);color:var(--notice-text);border-radius:8px;padding:10px 12px;margin:12px 0 16px;font-size:15px}
.notice.ok{background:var(--ok);color:var(--ok-text)}
.consent p{margin:8px 0 14px}.consent .meta{margin:12px 0 0}
.how{margin:14px 0 0;padding:12px 14px;border-radius:8px;background:var(--bg);font-size:15px}
.how>:first-child{margin-top:0}.how>:last-child{margin-bottom:0}
ul{list-style:none;margin:16px 0 0;padding:0}
li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--line)}
.name{font-weight:600;overflow-wrap:anywhere}
.facts{display:block;color:var(--muted);font-size:14px}
form{margin:0;flex:none}
button{min-height:40px;background:var(--accent);color:var(--accent-text);border:0;border-radius:8px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}
button:focus-visible,a:focus-visible{outline:2px solid var(--text);outline-offset:2px}
.ended{color:var(--muted);font-size:14px;white-space:nowrap}
.keys{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
h3{font-size:14px;margin:0 0 8px;color:var(--muted);font-weight:600}
code{display:block;font:15px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin-bottom:8px;user-select:all;overflow-wrap:anywhere}
.key-meta{color:var(--muted);font-size:13px;margin:-4px 0 8px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
a{color:inherit}
`;

function layout(title: string, body: string, head = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">${head}<title>${escapeHtml(title)}</title><style>${STYLES}</style></head><body><main>${body}</main></body></html>`;
}

export function renderMessagePage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(message)}</p>`);
}

/**
 * The page a download redirect carries in its body: browsers that get the
 * redirect never show it; one that doesn't (a proxy dropped the Location)
 * follows the refresh instead, and the link is there for anyone left waiting.
 */
export function renderStartingPage(destination: string): string {
  const url = escapeHtml(destination);
  return layout(
    "Your download is starting",
    `<h1>Your download is starting</h1><p class="sub">If nothing happens in a few seconds, <a href="${url}" rel="noreferrer">start it here</a>.</p>`,
    `<meta http-equiv="refresh" content="0;url=${url}">`,
  );
}

export interface DownloadsPage {
  orderId: string;
  token: string;
  orderNumber?: string;
  items: ItemView[];
  notice?: string | null;
  /** The notice is good news (a download started), not a problem */
  noticeOk?: boolean;
}

const SIZE_UNITS = ["KB", "MB", "GB"];

/** 48234496 → "46 MB" */
export function formatSize(bytes?: number | null): string {
  if (!bytes || bytes < 0) {
    return "";
  }

  if (bytes < 1024) {
    return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  }

  let value = bytes / 1024;
  let unit = 0;

  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit++;
  }

  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${SIZE_UNITS[unit]}`;
}

function fileFacts(deliverable: ItemView["deliverables"][number]): string {
  const extension = deliverable.source === "bucket" ? (deliverable.filename ?? "").split(".").pop() : "";

  return [
    extension && extension.length <= 10 ? extension.toUpperCase() : null,
    formatSize(deliverable.size),
    deliverable.version ? `Version ${deliverable.version}` : null,
    // At zero the row itself says "No downloads left"
    deliverable.downloads_left === null || deliverable.downloads_left === 0
      ? null
      : `${deliverable.downloads_left} ${deliverable.downloads_left === 1 ? "download" : "downloads"} left`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function renderItem(page: DownloadsPage, item: ItemView): string {
  const { grant } = item;
  const meta = item.denial
    ? ""
    : grant.date_expires
      ? `<p class="meta">Available until ${escapeHtml(formatDate(grant.date_expires))}</p>`
      : "";

  const files = item.deliverables
    .map((deliverable) => {
      const facts = fileFacts(deliverable);
      const verb = deliverable.source === "bucket" ? "Download" : "Open";
      // Text, not a disabled button: a disabled button can't be focused, so
      // keyboard and screen reader users would never learn why
      const control = deliverable.denial
        ? `<span class="ended">${deliverable.denial === "limit" ? "No downloads left" : "Not available"}</span>`
        : item.consent_until
          ? `<span class="ended">Ready when you agree</span>`
          : `<form method="post"><input type="hidden" name="order" value="${escapeHtml(page.orderId)}"><input type="hidden" name="token" value="${escapeHtml(page.token)}"><input type="hidden" name="grant" value="${escapeHtml(grant.id)}"><input type="hidden" name="product" value="${escapeHtml(grant.product_id)}"><input type="hidden" name="deliverable" value="${escapeHtml(deliverable.id)}"><button type="submit">${verb}<span class="sr"> ${escapeHtml(deliverable.name)}</span></button></form>`;

      return `<li><div><span class="name">${escapeHtml(deliverable.name)}</span>${facts ? `<span class="facts">${escapeHtml(facts)}</span>` : ""}</div>${control}</li>`;
    })
    .join("");

  const keys = item.license_keys.length
    ? `<div class="keys"><h3>${item.license_keys.length === 1 ? "License key" : "License keys"}</h3>${item.license_keys
        .map((key) => {
          const notes = [
            key.status === "revoked" ? "Revoked" : null,
            key.date_expires ? `Valid until ${formatDate(key.date_expires)}` : null,
            key.activation_limit
              ? `${key.activations_used} of ${key.activation_limit} activations used`
              : null,
          ].filter(Boolean);

          return `<code>${escapeHtml(key.key)}</code>${notes.length ? `<p class="key-meta">${escapeHtml(notes.join(" · "))}</p>` : ""}`;
        })
        .join("")}</div>`
    : "";

  // The merchant's own note, written in the dashboard as plain text
  const how = !item.denial && item.instructions ? `<div class="how">${escapeHtml(item.instructions).replace(/\n/g, "<br>")}</div>` : "";

  // A used-up file is a dead end without a next step
  const usedUp = !item.denial && item.deliverables.some((deliverable) => deliverable.denial === "limit");
  const more = usedUp ? `<p class="meta">Need to download again? Reply to the email this link came in and ask the store for more downloads.</p>` : "";

  return `<section class="item"><h2>${escapeHtml(item.product_name)}${item.variant_name ? `<span class="variant">${escapeHtml(item.variant_name)}</span>` : ""}</h2>${meta}${item.denial ? `<p class="notice">${escapeHtml(DENIAL_MESSAGES[item.denial])}</p>` : ""}${how}${files ? `<ul>${files}</ul>` : ""}${more}${item.denial ? "" : keys}</section>`;
}

export function renderDownloadsPage(page: DownloadsPage): string {
  const title = page.orderNumber ? `Downloads for order ${page.orderNumber}` : "Your downloads";
  // Announced when the page loads after a button press
  const notice = page.notice ? `<p class="notice${page.noticeOk ? " ok" : ""}" role="${page.noticeOk ? "status" : "alert"}">${escapeHtml(page.notice)}</p>` : "";
  // Buyers in the EU, the EEA and the UK agree to immediate access before their first download: one answer for
  // the whole order, asked above its items
  const waiting = page.items.find((item) => !item.denial && item.consent_until);
  const consent = waiting
    ? `<section class="item consent" aria-labelledby="consent-title"><h2 id="consent-title">Before you download</h2><p>You can cancel this purchase within 14 days of buying it. To get your downloads now, you ask us to deliver them right away and accept that you can then no longer cancel for a refund.</p><form method="post"><input type="hidden" name="order" value="${escapeHtml(page.orderId)}"><input type="hidden" name="token" value="${escapeHtml(page.token)}"><input type="hidden" name="agree" value="1"><button type="submit">I agree, show my downloads</button></form><p class="meta">Not sure yet? Your downloads unlock by themselves on ${escapeHtml(formatDate(waiting.consent_until!))}.</p></section>`
    : "";
  const items = page.items.length
    ? page.items.map((item) => renderItem(page, item)).join("")
    : `<p class="sub">There's nothing to download for this order yet. If you just paid, give it a minute and reload this page.</p>`;

  return layout(
    title,
    `<h1>${escapeHtml(title)}</h1><p class="sub">This link is only for you. Keep the email it came in so you can come back.</p>${notice}${consent}${items}`,
  );
}

export function htmlResponse(html: string, status = 200): SwellResponse {
  return new SwellResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
