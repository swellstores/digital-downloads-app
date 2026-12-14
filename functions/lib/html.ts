import type { Denial } from "./access";
import type { ItemView } from "./grants";
import type { StoreLook } from "./store-look";
import { fill, TEXT_DEFAULTS, type StorefrontText } from "./storefront-text";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * How a page is shown: the Storefront text, in the buyer's language when the store has it, and the store's logo,
 * name and color.
 */
export interface PageLook {
  text: StorefrontText;
  /** Dates are written for this locale */
  locale?: string;
  /** The page's lang attribute: set only when the words are known to be in that language */
  lang?: string;
  store?: StoreLook | null;
}

const ENGLISH: PageLook = { text: TEXT_DEFAULTS, lang: "en" };

function formatDate(value: string, locale?: string): string {
  const date = new Date(value);

  try {
    return date.toLocaleDateString(locale ?? "en-US", { dateStyle: "medium" });
  } catch {
    return date.toLocaleDateString("en-US", { dateStyle: "medium" });
  }
}

/** The short label for each reason a purchase or a file can't be downloaded, as the account's block shows it. */
export function denialText(text: StorefrontText, denial: Denial): string {
  const labels: Record<Denial, string> = {
    revoked: text.status_revoked,
    suspended: text.status_suspended,
    ended: text.status_ended,
    canceled: text.status_canceled,
    refunded: text.status_refunded,
    expired: text.status_expired,
    limit: text.status_limit,
  };

  return labels[denial] ?? text.status_other;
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
.brand{margin:0 0 28px;font-size:18px;font-weight:600}
.brand img{display:block;max-width:100%;height:auto}.brand img:not([width]){max-height:64px;width:auto}
@media (prefers-color-scheme:dark){.brand img{background:#fff;padding:8px 10px;border-radius:8px}}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
a{color:inherit}
`;

/** The store's logo, else its name, above the page; its color on the buttons. */
function brand(store?: StoreLook | null): { header: string; style: string; title: string } {
  if (!store) {
    return { header: "", style: "", title: "" };
  }

  const name = escapeHtml(store.name ?? "");
  const logo = store.logo
    ? `<img src="${escapeHtml(store.logo.url)}" alt="${name}"${store.logo.width ? ` width="${store.logo.width}"` : ""}>`
    : name;
  const color = store.color
    ? `:root{--accent:${store.color.background};--accent-text:${store.color.text}}@media (prefers-color-scheme:dark){:root{--accent:${store.color.background};--accent-text:${store.color.text}}}`
    : "";

  return { header: logo ? `<header class="brand">${logo}</header>` : "", style: color, title: store.name ? ` · ${store.name}` : "" };
}

function layout(title: string, body: string, head = "", look: Pick<PageLook, "lang" | "store"> = {}): string {
  const { header, style, title: suffix } = brand(look.store);
  const lang = look.lang ? ` lang="${escapeHtml(look.lang)}"` : "";

  return `<!doctype html><html${lang}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">${head}<title>${escapeHtml(title + suffix)}</title><style>${STYLES}${style}</style></head><body><main>${header}${body}</main></body></html>`;
}

export function renderMessagePage(title: string, message: string, look: Pick<PageLook, "lang" | "store"> = ENGLISH): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(message)}</p>`, "", look);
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
    ENGLISH,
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
  look?: PageLook;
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

function fileFacts(text: StorefrontText, deliverable: ItemView["deliverables"][number]): string {
  const extension = deliverable.source === "bucket" ? (deliverable.filename ?? "").split(".").pop() : "";
  const left = deliverable.downloads_left;

  return [
    extension && extension.length <= 10 ? extension.toUpperCase() : null,
    formatSize(deliverable.size),
    deliverable.version ? fill(text.version, { version: deliverable.version }) : null,
    // At zero the row itself says "No downloads left"
    left === null || left === 0 ? null : fill(left === 1 ? text.left_one : text.left_other, { count: left }),
  ]
    .filter(Boolean)
    .join(" · ");
}

function renderItem(page: DownloadsPage, look: PageLook, item: ItemView): string {
  const { text, locale } = look;
  const { grant } = item;
  const meta = item.denial
    ? ""
    : grant.date_expires
      ? `<p class="meta">${escapeHtml(fill(text.until, { date: formatDate(grant.date_expires, locale) }))}</p>`
      : "";

  const files = item.deliverables
    .map((deliverable) => {
      const facts = fileFacts(text, deliverable);
      const verb = deliverable.source === "bucket" ? text.download : text.open;
      // Text, not a disabled button: a disabled button can't be focused, so
      // keyboard and screen reader users would never learn why
      const control = deliverable.denial
        ? `<span class="ended">${escapeHtml(deliverable.denial === "limit" ? text.status_limit : text.status_other)}</span>`
        : item.consent_until
          ? `<span class="ended">${escapeHtml(text.status_consent)}</span>`
          : `<form method="post"><input type="hidden" name="order" value="${escapeHtml(page.orderId)}"><input type="hidden" name="token" value="${escapeHtml(page.token)}"><input type="hidden" name="grant" value="${escapeHtml(grant.id)}"><input type="hidden" name="product" value="${escapeHtml(grant.product_id)}"><input type="hidden" name="deliverable" value="${escapeHtml(deliverable.id)}"><button type="submit">${escapeHtml(verb)}<span class="sr"> ${escapeHtml(deliverable.name)}</span></button></form>`;

      return `<li><div><span class="name">${escapeHtml(deliverable.name)}</span>${facts ? `<span class="facts">${escapeHtml(facts)}</span>` : ""}</div>${control}</li>`;
    })
    .join("");

  const keys = item.license_keys.length
    ? `<div class="keys"><h3>${escapeHtml(item.license_keys.length === 1 ? text.keys_one : text.keys_other)}</h3>${item.license_keys
        .map((key) => {
          const limit = key.activation_limit;
          const notes = [
            key.status === "revoked" ? text.key_revoked : null,
            key.date_expires ? fill(text.key_until, { date: formatDate(key.date_expires, locale) }) : null,
            limit ? fill(limit === 1 ? text.key_devices_one : text.key_devices_other, { used: key.activations_used, count: limit }) : null,
          ].filter(Boolean);

          return `<code>${escapeHtml(key.key)}</code>${notes.length ? `<p class="key-meta">${escapeHtml(notes.join(" · "))}</p>` : ""}`;
        })
        .join("")}</div>`
    : "";

  // The merchant's own note, written in the dashboard as plain text
  const how = !item.denial && item.instructions ? `<div class="how">${escapeHtml(item.instructions).replace(/\n/g, "<br>")}</div>` : "";

  // A used-up file is a dead end without a next step
  const usedUp = !item.denial && item.deliverables.some((deliverable) => deliverable.denial === "limit");
  const more = usedUp ? `<p class="meta">${escapeHtml(text.page_ask_more)}</p>` : "";

  return `<section class="item"><h2>${escapeHtml(item.product_name)}${item.variant_name ? `<span class="variant">${escapeHtml(item.variant_name)}</span>` : ""}</h2>${meta}${item.denial ? `<p class="notice">${escapeHtml(denialText(text, item.denial))}</p>` : ""}${how}${files ? `<ul>${files}</ul>` : ""}${more}${item.denial ? "" : keys}</section>`;
}

export function renderDownloadsPage(page: DownloadsPage): string {
  const look = page.look ?? ENGLISH;
  const { text, locale } = look;
  const title = page.orderNumber ? fill(text.page_title, { number: page.orderNumber }) : text.title;
  // Announced when the page loads after a button press
  const notice = page.notice ? `<p class="notice${page.noticeOk ? " ok" : ""}" role="${page.noticeOk ? "status" : "alert"}">${escapeHtml(page.notice)}</p>` : "";
  // Buyers in the EU, the EEA and the UK agree to immediate access before their first download: one answer for
  // the whole order, asked above its items
  const waiting = page.items.find((item) => !item.denial && item.consent_until);
  const consent = waiting
    ? `<section class="item consent" aria-labelledby="consent-title"><h2 id="consent-title">${escapeHtml(text.consent_title)}</h2><p>${escapeHtml(text.consent_text)}</p><form method="post"><input type="hidden" name="order" value="${escapeHtml(page.orderId)}"><input type="hidden" name="token" value="${escapeHtml(page.token)}"><input type="hidden" name="agree" value="1"><button type="submit">${escapeHtml(text.consent_agree)}</button></form><p class="meta">${escapeHtml(fill(text.consent_later, { date: formatDate(waiting.consent_until!, locale) }))}</p></section>`
    : "";
  const items = page.items.length
    ? page.items.map((item) => renderItem(page, look, item)).join("")
    : `<p class="sub">${escapeHtml(text.page_empty)}</p>`;

  return layout(
    title,
    `<h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(text.page_intro)}</p>${notice}${consent}${items}`,
    "",
    look,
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
