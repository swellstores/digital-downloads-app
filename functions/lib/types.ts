export interface Deliverable {
  id: string;
  parent_id?: string;
  name: string;
  source?: "link" | "bucket";
  url?: string | null;
  object_key?: string | null;
  filename?: string | null;
  size?: number | null;
  content_type?: string | null;
  variant_id?: string | null;
  version?: string | null;
  date_updated?: string;
  package?: boolean;
  platform?: string | null;
  changelog?: string | null;
  requires?: string | null;
  requires_php?: string | null;
  tested?: string | null;
}

/** A product's `$app.digital_downloads` values, with deliverables loaded. */
export interface DigitalConfig {
  deliverables: Deliverable[];
  download_limit?: number | null;
  access_days?: number | null;
  license_enabled?: boolean;
  license_source?: "generate" | "pool";
  license_pattern?: string | null;
  license_activation_limit?: number | null;
  license_valid_days?: number | null;
  license_tiers?: Array<{ variant_id: string; activation_limit?: number | null }> | null;
  license_seats_from_quantity?: boolean;
  license_renewal?: "new_key" | "extend";
  /** A "How to use this" note shown to buyers with their downloads */
  instructions?: string | null;
}

export interface Product {
  id: string;
  name: string;
  type?: string;
  $app?: Record<string, any>;
}

export interface BundleItem {
  id: string;
  product_id: string;
  variant_id?: string | null;
  quantity?: number;
  quantity_total?: number;
  product_name?: string;
  variant?: { name?: string } | null;
}

export interface OrderItem {
  id: string;
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  product_name?: string;
  variant?: { name?: string } | null;
  bundle_items?: BundleItem[] | null;
  /** For a product delivered inside a bundle: the bundle's own line */
  bundle_line_id?: string;
  quantity_canceled?: number;
  quantity_returned?: number;
  /** How the line was sold: a product's subscription purchase option sets type "subscription" */
  purchase_option?: { type?: string | null } | null;
}

export interface Order {
  id: string;
  number?: string;
  account_id?: string | null;
  subscription_id?: string | null;
  items?: OrderItem[];
  grand_total?: number;
  draft?: boolean;
  paid?: boolean;
  canceled?: boolean;
  refunded?: boolean;
  date_created?: string;
  /** The language the buyer shopped in, e.g. "fr-CA" */
  display_locale?: string | null;
  /** The sales channel that created the order: `storefront_id` names the storefront it was placed in */
  channel?: { type?: string; source?: string; storefront_id?: string | null } | null;
  billing?: { country?: string | null } | null;
  shipping?: { country?: string | null } | null;
  account?: { email?: string; first_name?: string; name?: string } | null;
  $app?: Record<string, any>;
}

export interface OrderAppValues {
  access_token?: string | null;
  downloads_url?: string | null;
  access_status?: "granted" | "revoked" | null;
  date_granted?: string | null;
  date_notified?: string | null;
  keys_missing?: number | null;
}

export type GrantStatus = "active" | "suspended" | "revoked";

export interface Grant {
  id: string;
  order_id: string;
  item_id: string;
  account_id?: string | null;
  product_id: string;
  variant_id?: string | null;
  subscription_id?: string | null;
  /** Secret in the order's downloads link, the same on every grant of the order */
  access_token?: string | null;
  quantity?: number;
  status: GrantStatus;
  reason?: string | null;
  download_counts?: Record<string, number> | null;
  /** When each file was last downloaded, for the retry window */
  last_downloads?: Record<string, string> | null;
  download_limit?: number | null;
  date_expires?: string | null;
  date_last_download?: string | null;
  /** When the buyer agreed to immediate access, giving up their right to cancel, and where */
  date_consent?: string | null;
  consent_place?: string | null;
  /** The language of the agreement the buyer saw, when known */
  consent_locale?: string | null;
  /** The agreement as the buyer saw it: heading, text and button */
  consent_words?: string | null;
  date_created?: string;
}

export interface Activation {
  instance_id: string;
  name?: string | null;
  date_created?: string;
}

export interface LicenseKey {
  id: string;
  key: string;
  /** The key without spaces, in upper case: what lookups match */
  key_lookup?: string | null;
  /** Why the key was revoked: "order" when its whole order was, else on its own */
  reason?: string | null;
  product_id: string;
  variant_id?: string | null;
  source: "generated" | "pool";
  status: "available" | "assigned" | "revoked";
  claims?: number;
  order_id?: string | null;
  item_id?: string | null;
  grant_id?: string | null;
  account_id?: string | null;
  subscription_id?: string | null;
  activation_limit?: number | null;
  /** How many activations the key holds, kept beside them so a conditional write can check the limit */
  activation_count?: number | null;
  /** Units this key covers; its limit is the variant's limit times this */
  seats?: number | null;
  /** The variant name it was sold as */
  tier?: string | null;
  activations?: Activation[] | null;
  date_assigned?: string | null;
  date_expires?: string | null;
}

export interface Subscription {
  id: string;
  status?: string;
  order_id?: string | null;
  order_item_id?: string | null;
  date_period_end?: string | null;
  canceled?: boolean;
  paused?: boolean;
}

export interface Page<T> {
  count?: number;
  results: T[];
}
