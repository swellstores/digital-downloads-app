// Shapes the admin pages and the dashboard's fields share with the server. Import-free, so browser code can use it.

export interface ProductRef {
  id: string;
  name: string;
  image: string | null;
}

export interface FileRow {
  id: string;
  product_id: string;
  product: ProductRef | null;
  variant_id: string | null;
  variant: string | null;
  name: string;
  // An uploaded file, or a link to another site
  kind: "file" | "link";
  filename: string | null;
  type: string;
  size: number | null;
  url: string | null;
  version: string | null;
  date_updated: string | null;
  // Downloads in the last 30 days (retries not counted)
  downloads: number;
  // For software: the package update checks offer
  package: boolean;
  platform: string | null;
  changelog: string | null;
}

export interface FileList {
  files: FileRow[];
  count: number;
  page: number;
  pages: number;
  counts: { all: number; file: number; link: number };
}

export interface ProductOption {
  id: string;
  name: string;
  sku: string | null;
  image: string | null;
  ships: boolean;
  variants: { id: string; name: string }[];
}

// What a file name was matched to, for uploading many files at once
export interface FileMatch {
  filename: string;
  product: ProductOption | null;
  // How it matched: the product's SKU, its address (slug) or its name
  by: "sku" | "slug" | "name" | null;
  // A file of this product with the same file name, which the upload would replace
  replaces: { id: string; name: string } | null;
}

export const PAGE_SIZE = 25;
