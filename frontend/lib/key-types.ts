// Shapes the License keys page shares with the server. Import-free, so browser code can use it.

// The table's status filter. "assigned" is a sold key.
export type KeyFilter = "assigned" | "available" | "revoked" | "all";

// A device (or site) a key is activated on
export interface KeyDevice {
  id: string;
  name: string | null;
  date: string | null;
}

export interface KeyRow {
  id: string;
  key: string;
  product_id: string;
  product: { id: string; name: string; image: string | null } | null;
  // The variant's name: what the key was sold as, or the only variant an imported key is for
  tier: string | null;
  // Imported ahead of time, not generated at purchase
  imported: boolean;
  // "expired" is a sold key past its date
  status: "available" | "assigned" | "revoked" | "expired";
  order_id: string | null;
  // The order's number
  order: string | null;
  devices: KeyDevice[];
  // null is unlimited
  device_limit: number | null;
  date_assigned: string | null;
  date_expires: string | null;
}

// What an action on a key changes of its row
export type KeyChange = Pick<KeyRow, "status" | "devices">;

export interface KeyList {
  keys: KeyRow[];
  count: number;
  page: number;
  pages: number;
  counts: Record<KeyFilter, number>;
}

// A product with license keys turned on. Its first fields are a product picker's own (ProductOption).
export interface KeyProduct {
  id: string;
  name: string;
  sku: string | null;
  image: string | null;
  ships: boolean;
  variants: { id: string; name: string }[];
  // Sells keys the merchant imported; otherwise a key is generated for each purchase
  imported: boolean;
  // Imported keys not sold yet
  left: number;
  sold: number;
}

export interface KeysData {
  list: KeyList;
  products: KeyProduct[];
  // Every product with keys turned on; more than `products` when the store has many
  product_count: number;
  // At or below this many imported keys left, a product is running low
  low_stock: number;
  // The product the table is filtered to
  product: { id: string; name: string; sku: string | null; image: string | null; ships: boolean; variants: { id: string; name: string }[] } | null;
}

export interface ImportResult {
  imported: number;
  // Keys that were already there
  skipped: number;
  // The product's imported keys left to sell
  left: number;
}

// Keys per import request: each is one write, and a request has to finish in seconds
export const IMPORT_BATCH = 200;
