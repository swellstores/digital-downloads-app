import { adminRoute } from "@/lib/admin";
import { exportKeys, keyQueryFrom } from "@/lib/keys";
import { handle } from "@/lib/swell";

// The keys matching the page's filters (?status=&product=&search=), as a CSV file to download
export const GET = (request: Request) =>
  handle(async () => {
    const admin = await adminRoute(request);
    const csv = await exportKeys(admin, keyQueryFrom(new URL(request.url).searchParams));
    // The mark at the start has spreadsheet apps read product names as UTF-8
    return new Response(`﻿${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="license-keys-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
