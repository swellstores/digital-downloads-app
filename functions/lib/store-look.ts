/**
 * How the store looks on the emailed downloads page: the logo and color from its email branding (Settings ›
 * Notifications), the same ones Swell's order emails use, so the page matches the email that links to it. Its name
 * and default language come from the store's details. Each read may fail; the page then shows less.
 */
export interface StoreLook {
  name: string | null;
  /** The store's default language: its own words in Storefront text are written in it */
  locale: string | null;
  logo: { url: string; width: number | null } | null;
  /** A hex color for buttons, with the text color that reads on it */
  color: { background: string; text: string } | null;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Dark text on a light color, white on a dark one. */
export function textOn(hex: string): string {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (c) => c + c) : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  // White reads on it when it contrasts at least as well as near-black does
  return (1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05) ? "#fff" : "#1d1d1b";
}

export async function storeLook(req: SwellRequest): Promise<StoreLook> {
  const [branding, details] = await Promise.all([
    req.swell.get("/settings/notifications").catch(() => null) as Promise<Record<string, any> | null>,
    req.swell.get("/:details").catch(() => null) as Promise<Record<string, any> | null>,
  ]);
  // A file field: its url on the file itself, or under `file` as images keep it
  const url = branding?.store_logo?.url ?? branding?.store_logo?.file?.url;
  const width = Number(branding?.store_logo_width);
  const color = typeof branding?.store_color === "string" && HEX.test(branding.store_color.trim()) ? branding.store_color.trim() : null;

  return {
    name: typeof details?.name === "string" && details.name.trim() ? details.name.trim().slice(0, 200) : null,
    locale: typeof details?.locale === "string" ? details.locale : null,
    logo: typeof url === "string" && url.startsWith("https://") ? { url, width: width >= 20 && width <= 600 ? Math.round(width) : null } : null,
    color: color ? { background: color, text: textOn(color) } : null,
  };
}
