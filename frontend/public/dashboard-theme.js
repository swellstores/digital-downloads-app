// Gives the admin pages the look the Swell dashboard shows, and follows it while a page is open: light or dark, and
// a theme's colors, fonts and corners. The dashboard answers "swell:theme:get" with {scheme, ui: {tokens, config,
// fonts}}. The classic dashboard sends no `ui`: the page then keeps the standard look, from Swell's dashboard.css
// (linked in app/layout.tsx).
const root = document.documentElement;
let shown = { scheme: root.dataset.theme };
let names = [];

// Swell UI, whose elements the pages are built from. Configured before any element's code arrives, so they first
// appear in the dashboard's look.
const kit = Promise.all([import("/.swell/ui/v1/index.js"), import("/.swell/ui/v1/dashboard.js")]);
const configure = ([{ configure }, { default: look }]) => configure({ ...look, ...shown.ui?.config, theme: shown.scheme });

function show(theme) {
  shown = theme;
  const { scheme, dashboard = "", ui = {} } = theme;
  root.dataset.theme = scheme;
  root.dataset.dashboard = dashboard;
  root.style.colorScheme = scheme;
  // The last theme's own values go, so nothing of it stays behind
  for (const name of names) root.style.removeProperty(`--swell-dashboard-${name}`);
  names = Object.keys(ui.tokens ?? {});
  for (const name of names) root.style.setProperty(`--swell-dashboard-${name}`, ui.tokens[name]);
  showFonts(ui.fonts?.startsWith("https://fonts.googleapis.com/") ? ui.fonts : null);
  kit.then(configure, () => {});
}

function showFonts(href) {
  const link = document.getElementById("theme-fonts");
  if (link?.getAttribute("href") === href) return;
  link?.remove();
  if (href) document.head.append(Object.assign(document.createElement("link"), { id: "theme-fonts", rel: "stylesheet", href }));
}

window.addEventListener("message", ({ source, data }) => {
  // Only the page around this one, the dashboard
  if (source === window.parent && data?.type === "swell:theme") show(data);
});
if (window.parent !== window) window.parent.postMessage({ type: "swell:theme:get" }, "*");

// The elements these pages use, fetched while the page's own code loads
const ELEMENTS = ["button", "input", "select", "select-option", "radio", "radio-option", "checkbox", "textarea", "chip", "lookup", "lookup-list", "lookup-option"];
kit.then((modules) => {
  configure(modules);
  return modules[0].load(ELEMENTS.map((name) => `swell-${name}`));
}).catch(() => {});
