// The words shoppers see from the app: its storefront blocks and their messages, the page after checkout, the emailed
// downloads page and the download links' own pages (settings/text.json, "Storefront text"): the
// merchant's own, translated per language when they gave one, else ours. The proxy routes send them with the data, so
// the block's script holds no words of its own. Plural words come in pairs (_one, _other). Imports only a type.

import type { Denial } from "./access";

export const TEXT_DEFAULTS = {
  title: "Your downloads",
  empty: "No downloads yet. Your purchases will show up here.",
  sign_in: "Sign in to see your downloads",
  unavailable: "Your downloads can't be shown right now. Try again in a few minutes.",
  until: "Available until {date}",
  status_consent: "Unlocks when you agree",
  status_limit: "No downloads left",
  status_suspended: "Paused",
  status_ended: "Subscription ended",
  status_expired: "Expired",
  status_revoked: "Access removed",
  status_canceled: "Order canceled",
  status_refunded: "Refunded",
  status_other: "No longer available",
  manage_subscription: "Manage subscription",
  consent_title: "Before you download",
  consent_text: "You can cancel this purchase within 14 days of buying it. To get your downloads now, you ask us to deliver them right away and accept that you can then no longer cancel for a refund.",
  consent_agree: "I agree, show my downloads",
  consent_later: "Not sure yet? Your downloads unlock by themselves on {date}.",
  version: "Version {version}",
  left_one: "{count} download left",
  left_other: "{count} downloads left",
  download: "Download",
  open: "Open",
  view: "View",
  keys_one: "License key",
  keys_other: "License keys",
  key_devices_one: "{used} of {count} device",
  key_devices_other: "{used} of {count} devices",
  key_until: "Valid until {date}",
  key_revoked: "This key is no longer valid",
  remove_device: "Remove",
  orders_one: "Order",
  orders_other: "Orders",
  order_number: "#{number}",
  guest_order: "Order #{number}: we send these downloads by email.",
  guest_send: "Email me these downloads",
  for_order: "for order #{number}",
  more: "Showing your most recent purchases.",
  more_link: "See all orders",
  order_ready: "Thanks! Your downloads are ready",
  order_thanks: "Thanks for your order",
  order: "Order #{number}",
  order_emailed: "We've also emailed these downloads to you. This page shows them for 24 hours.",
  order_more: "This order has more downloads than fit on this page. The email we sent you has them all.",
  order_preparing: "Getting your downloads ready…",
  order_preparing_text: "This usually takes a few seconds.",
  order_check: "Check again",
  order_awaiting: "We'll email your downloads as soon as your payment arrives.",
  order_closed: "This page showed your downloads for 24 hours after your order. Use the link in your email, or sign in to your account.",
  order_sign_in: "Sign in",
  find_title: "Find your downloads",
  find_text: "Bought without an account? Enter the email address you used and we'll send you links to your downloads.",
  find_email: "Email address",
  find_button: "Email my downloads",
  page_title: "Downloads for order #{number}",
  page_intro: "This link is only for you. Keep the email it came in so you can come back.",
  page_empty: "There's nothing to download for this order yet. If you just paid, give it a minute and reload this page.",
  page_agreed: "Thanks. Your downloads are ready.",
  page_missing: "That download is no longer available.",
  page_broken: "This download isn't set up correctly. Please contact the store.",
  page_ask_more: "Need to download again? Reply to the email this link came in and ask the store for more downloads.",
  page_invalid: "This link isn't valid",
  page_invalid_text: "Check that you opened the whole link from your email, or ask the store to send it again.",
  msg_download_not_found: "That download wasn't found.",
  msg_order_not_found: "That order wasn't found.",
  msg_device_not_found: "That device wasn't found.",
  msg_consent_needed: "Agree to immediate access first.",
  msg_device_removed: "Device removed. You can activate your key somewhere else now.",
  msg_email_sent: "We've emailed your downloads for this order. Check your inbox in a few minutes.",
  find_sent: "If we found purchases for that email address, we've sent links to it. Check your inbox and spam folder in a few minutes.",
  find_invalid: "Enter the email address you bought with.",
  start_title: "Your download is starting",
  start_text: "If nothing happens in a few seconds, [start it here].",
  link_expired_title: "This download link has expired",
  link_expired_text: "Go back to your downloads and choose Download again.",
  link_ended_title: "This download isn't available",
};
export type StorefrontText = typeof TEXT_DEFAULTS;

const MAX = 600;

// The words for a language: the translation when the merchant gave one (for "fr-CA", else "fr"), else their text,
// else ours. Settings come back namespaced by file, translations under $locale.<locale>.text.
export function readText(raw: Record<string, any> | null | undefined, locale?: string | null): StorefrontText {
  const own = raw?.text ?? {};
  const lang = locale ? raw?.$locale?.[locale]?.text ?? raw?.$locale?.[locale.split("-")[0]]?.text ?? {} : {};
  const text = { ...TEXT_DEFAULTS };
  for (const key of Object.keys(text) as (keyof StorefrontText)[]) {
    const value = [lang[key], own[key]].find((v) => typeof v === "string" && v.trim());
    if (value) text[key] = String(value).trim().slice(0, MAX);
  }
  return text;
}

const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;

/** A locale code, or undefined when the value isn't one. */
export function localeOf(value: string | null | undefined): string | undefined {
  return value && LOCALE.test(value) ? value : undefined;
}

/** The first language a browser asks for ("de-DE,de;q=0.9,en;q=0.8" → "de-DE"). */
export function browserLocale(acceptLanguage: string | null | undefined): string | undefined {
  return localeOf(acceptLanguage?.split(",")[0]?.split(";")[0]?.trim());
}

/** The merchant's translation for this locale exists (for "fr-CA", or else "fr"): the words are in that language. */
export function translated(raw: Record<string, any> | null | undefined, locale?: string | null): boolean {
  return Boolean(locale && (raw?.$locale?.[locale]?.text ?? raw?.$locale?.[locale.split("-")[0]]?.text));
}

/** Fills in the words in braces: fill("Version {version}", { version: "2.1" }) → "Version 2.1". */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
}

/** Why a purchase can't be downloaded, in the same short words the account shows. */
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

/** The agreement as the buyer saw it: its heading, its text and the button they pressed. */
export function consentWords(text: StorefrontText): string {
  return [text.consent_title, text.consent_text, text.consent_agree].join("\n\n");
}

/**
 * The language of the agreement the buyer saw, going by its text: the translation's when there is one for their
 * locale (or its base language), the store's default for the merchant's own words, else English for ours.
 */
export async function consentLocale(
  raw: Record<string, any> | null | undefined,
  locale: string | null | undefined,
  storeLocale: () => Promise<string | null | undefined>,
): Promise<string | null> {
  const has = (text: any) => typeof text?.consent_text === "string" && text.consent_text.trim() !== "";
  if (locale) {
    const base = locale.split("-")[0];
    if (has(raw?.$locale?.[locale]?.text)) return locale;
    if (has(raw?.$locale?.[base]?.text)) return base;
  }
  if (has(raw?.text)) return (await storeLocale()) ?? null;
  return "en";
}
