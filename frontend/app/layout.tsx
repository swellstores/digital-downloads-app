import { Suspense } from "react";
import type { Metadata } from "next";
import { Shell, Tab } from "@/components/admin/shell";
import { kitConfig, THEME_CSS } from "@/lib/dashboard-theme";
import { dashboardScheme, pageAdmin } from "@/lib/page";
import { appPath } from "@/lib/swell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Digital Downloads",
  description: "Manage your store's files, buyers and license keys",
};

// Swell UI comes from the Swell platform, which serves it on every app's own address. Configured here, before any
// element's code arrives, so the elements first appear in the dashboard's look.
const KIT = "/.swell/ui/v1/index.js";
const ELEMENTS = [
  "button",
  "input",
  "select",
  "select-option",
  "radio",
  "radio-option",
  "checkbox",
  "popover",
  "textarea",
  "switch",
  "chip",
  "lookup",
  "lookup-list",
  "lookup-option",
].map((name) => `swell-${name}`);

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
  // Configure first, then fetch the elements these pages use while the page's own code loads
  const configure = `import{configure,load}from"${KIT}";configure(${JSON.stringify(kitConfig(scheme)).replace(/</g, "\\u003c")});load(${JSON.stringify(ELEMENTS)}).catch(()=>{});`;
  return (
    <html lang="en" data-theme={scheme}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />
        <link rel="modulepreload" href={KIT} />
        <script type="module" data-cfasync="false" dangerouslySetInnerHTML={{ __html: configure }} />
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
