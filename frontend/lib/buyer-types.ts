// Shapes the Buyers page shares with the server. Import-free, so browser code can use it.

// The Access view's filter. "paused" is a subscription that is paused or has ended ("suspended" in the data).
export const BUYER_STATUSES = ["active", "paused", "revoked", "all"] as const;
export type BuyerStatus = (typeof BUYER_STATUSES)[number];

// One purchase: a digital product on a paid order, and the access it gave
export interface BuyerRow {
  id: string;
  order_id: string;
  order_number: string | null;
  name: string | null;
  email: string | null;
  // Bought without signing in
  guest: boolean;
  product: string;
  variant: string | null;
  // What <AccessBadge> shows: "active", "limit" (every file used up), or why access is off
  status: string;
  // Downloads used, across the purchase's files
  downloads: number;
  expires: string | null;
  // Access follows a subscription instead of an end date
  subscription: boolean;
  last_download: string | null;
}

export interface BuyerList {
  buyers: BuyerRow[];
  count: number;
  page: number;
  pages: number;
  counts: Record<BuyerStatus, number>;
}

export interface BuyerFile {
  id: string;
  name: string;
  used: number;
  // Downloads left, or null when there is no limit
  left: number | null;
}

export interface BuyerKey {
  key: string;
  status: "active" | "revoked" | "expired";
  // The variant it was sold as
  tier: string | null;
  expires: string | null;
  // Devices the key allows, or null when there is no limit
  limit: number | null;
  devices: { id: string; name: string | null }[];
}

// One purchase in full, for the panel
export interface BuyerDetail {
  row: BuyerRow;
  files: BuyerFile[];
  keys: BuyerKey[];
  // When the downloads email was last sent
  notified: string | null;
}

export interface DownloadRow {
  id: string;
  date: string | null;
  file: string;
  order_id: string;
  order_number: string | null;
  // Where the buyer downloaded from: email_page, account, confirmation or update
  place: string | null;
  // Downloaded again within 30 minutes, so it didn't count against the limit
  retry: boolean;
}

export interface DownloadList {
  downloads: DownloadRow[];
  count: number;
  page: number;
  pages: number;
}
