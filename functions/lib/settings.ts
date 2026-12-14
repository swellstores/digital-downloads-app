import type { StorageSettings } from "./s3";

export interface DeliverySettings {
  download_limit?: number | null;
  access_days?: number | null;
  /** Buyers in the EU, EEA and UK agree to immediate access before their first download */
  eu_consent?: boolean | null;
}

export interface LicenseSettings {
  low_stock_threshold?: number | null;
  /** Days a subscription's keys keep validating after its paid period, while the renewal settles */
  grace_days?: number | null;
}

export interface AppSettings {
  /** The installed app's ObjectId, which the settings record is keyed by */
  id?: string;
  delivery: DeliverySettings;
  licenses: LicenseSettings;
  storage: StorageSettings;
  /** The whole record, for the Storefront text and its translations (storefront-text.ts readText) */
  raw: Record<string, any>;
}

// Installed apps start with empty settings: defaults in settings/*.json are
// only shown in the form, so the code applies them when a value is unset
const DEFAULT_LOW_STOCK_THRESHOLD = 10;
const DEFAULT_GRACE_DAYS = 7;

/** Settings come back namespaced by settings file name. */
export async function getSettings(req: SwellRequest, locale?: string | null): Promise<AppSettings> {
  const all = (await settingsRecord(req, locale)) ?? {};

  return {
    id: all.id,
    delivery: all.delivery ?? {},
    licenses: {
      ...all.licenses,
      low_stock_threshold: all.licenses?.low_stock_threshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      grace_days: all.licenses?.grace_days ?? DEFAULT_GRACE_DAYS,
    },
    storage: all.storage ?? {},
    raw: all,
  };
}

/**
 * The app's settings record. With a locale, the Storefront text's translations for it and its base language come
 * along under $locale, where readText looks: Swell keeps $locale only when asked for a list of languages, so "es"
 * goes as "es,es". A language the store hasn't translated is simply missing there.
 */
export function settingsRecord(req: SwellRequest, locale?: string | null): Promise<Record<string, any> | null> {
  // Read once per request and language: the words and the delivery settings of one answer share it
  let byLocale = READS.get(req);
  if (!byLocale) READS.set(req, (byLocale = new Map()));
  const key = locale ?? "";
  let read = byLocale.get(key);
  if (!read) {
    read = Promise.resolve(
      locale ? req.swell.get(`/settings/${req.appId}`, { $locale: `${locale},${locale.split("-")[0]}` }) : req.swell.settings(),
    );
    byLocale.set(key, read);
  }
  return read;
}

const READS = new WeakMap<object, Map<string, Promise<Record<string, any> | null>>>();
