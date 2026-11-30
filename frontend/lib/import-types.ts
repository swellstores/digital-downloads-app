// Shapes of the Import page, shared by the browser and the server. Import-free.
import type { ProductOption } from "./types";

// One buyer from a CSV: who, which product, when, and a license key they already hold
export interface BuyerRow {
  // The row's number in the file, for messages
  line: number;
  email: string;
  name?: string;
  product_id: string;
  variant_id?: string | null;
  date?: string | null;
  key?: string | null;
}

export interface ProductMatches {
  // What each product text in the file (a SKU, an address or a name) is in this store
  [text: string]: ProductOption | null;
}

export interface ImportResult {
  // Buyers given access by this batch
  added: number;
  // Already imported before (the same buyer, product and date)
  kept: number;
  failed: { line: number; reason: string }[];
}

export interface OrdersCount {
  // Paid orders that include a product with files or keys
  orders: number;
  // Of those, how many already have their downloads
  with_access: number;
}

export interface OrdersBatch {
  checked: number;
  granted: number;
  // Where the next batch starts; null when every order has been checked
  next: string | null;
}
