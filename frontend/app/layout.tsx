import { Suspense } from "react";
import type { Metadata } from "next";
import { Shell, Tab } from "@/components/admin/shell";
import { dashboardScheme, pageAdmin } from "@/lib/page";
import { appPath } from "@/lib/swell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Digital Downloads",
  description: "Manage your store's files, buyers and license keys",
};

// The dashboard's standard look and Swell UI, both from the Swell platform, which serves them on every app's own address
const UI = "/.swell/ui/v1";

// The License keys tab, only for stores that sell keys: most sell files and links, and keys would be noise for
// them. It arrives after the page's frame.
async function KeysTab() {
  const admin = await pageAdmin();
  if (!admin) return null;
  const used = await admin.backend
    .get<{ count: number }>(appPath(admin.context, "license-keys"), { limit: 1, fields: "id" })
    .then(
      (r) => (r?.count ?? 0) > 0,
      () => false,
    );
  const enabled =
    used ||
    (await admin.backend
      .get<{ count: number }>("/products", { where: { [`$app.${admin.context.appId}.license_enabled`]: true }, limit: 1, fields: "id" })
      .then(
        (r) => (r?.count ?? 0) > 0,
        () => false,
      ));
  return enabled ? <Tab href="/keys" label="License keys" /> : null;
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const scheme = await dashboardScheme();
  return (
    // suppressHydrationWarning: dashboard-theme.js may set the theme here before React starts
    <html lang="en" data-theme={scheme} suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href={`${UI}/dashboard.css`} />
        <link rel="modulepreload" href={`${UI}/index.js`} />
        <link rel="modulepreload" href={`${UI}/dashboard.js`} />
        <script type="module" data-cfasync="false" src="/dashboard-theme.js" />
      </head>
      <body>
        <Shell
          keysTab={
            <Suspense fallback={null}>
              <KeysTab />
            </Suspense>
          }
        >
          {children}
        </Shell>
      </body>
    </html>
  );
}
