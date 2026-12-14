import { pressDownload, viewDownloads, type PageAnswer } from "../../../../../functions/lib/downloads-page";
import { renderMessagePage, renderStartingPage } from "../../../../../functions/lib/html";
import { functionReq, settle, storefrontContext } from "@/lib/swell";

// A buyer's downloads page for one order, on the store's own domain: /.swell/apps/digital_downloads/downloads
// ?order=<id>&token=<the order's link token>, the link in their email. The same page the app's function serves on
// the store's swell.store address, so guests need no account. Opening it counts nothing; only a button does.

const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "Content-Type": "text/html; charset=utf-8" };

function send(answer: PageAnswer) {
  if (answer.kind === "html") return new Response(answer.html, { status: answer.status, headers: HEADERS });
  return new Response(renderStartingPage(answer.location, answer.look), { status: 303, headers: { ...HEADERS, Location: answer.location } });
}

async function reqOf(request: Request) {
  try {
    return functionReq(await storefrontContext(request), request);
  } catch {
    return null;
  }
}

// Swell's signed context is missing, so the store's own words can't be read: the only page in English. The link in
// the email always has it; this is for an address opened some other way.
const outside = () => new Response(renderMessagePage("This link only works from the store", "Open the link from your email again."), { status: 403, headers: HEADERS });

export async function GET(request: Request) {
  const req = await reqOf(request);
  if (!req) return outside();
  const params = new URL(request.url).searchParams;
  return send(await viewDownloads(req, { order: params.get("order"), token: params.get("token") }));
}

export async function POST(request: Request) {
  const req = await reqOf(request);
  if (!req) return outside();
  const form = new URLSearchParams(await request.text());
  const answer = await pressDownload(req, Object.fromEntries(form));
  await settle(req);
  return send(answer);
}
