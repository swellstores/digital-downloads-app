// The words of the app's storefront blocks (settings/text.json, "Storefront text"): the merchant's own, translated
// per language when they gave one, else ours. The proxy routes send them with the data, so the block's script holds
// no words of its own. Plural words come in pairs (_one, _other). Imports nothing.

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
