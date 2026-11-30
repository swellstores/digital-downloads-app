import {
  isStorefrontRequest,
  requireStoreUser,
  SwellBackendAPI,
  SwellError,
  verifySwellContext,
  type StoreUser,
  type SwellRequestContext,
} from "@swell/apps-sdk";
import { StorageError } from "../../functions/lib/s3";

// Every request reaches this app through Swell with a signed Swell-Context. Verify it once per request and pass the
// result on; it is server-only (it holds the app's access token).
export async function contextOf(request: Request): Promise<SwellRequestContext> {
  if (request.headers.get("Swell-Context") === null) {
    throw new SwellError("Not connected to a store. Run `swell app dev` from the app folder.", {
      status: 401,
      code: "invalid_swell_context",
    });
  }
  return verifySwellContext(request.headers);
}

// A shopper's storefront page, through the app proxy (/.swell/apps/digital_downloads/...). Public: it proves the store
// and storefront, not a person. accountId is the signed-in customer, if any.
export async function storefrontContext(request: Request): Promise<SwellRequestContext> {
  const context = await contextOf(request);
  if (!isStorefrontRequest(context)) throw new SwellError("Storefront requests only", { status: 403, code: "forbidden" });
  return context;
}

// A store user: the app's pages in the dashboard, or its fields on the dashboard's product and customer pages.
export async function adminContext(request: Request): Promise<{ context: SwellRequestContext; user: StoreUser }> {
  const context = await contextOf(request);
  if (context.surface === "storefront") throw new SwellError("Store users only", { status: 403, code: "forbidden" });
  return { context, user: requireStoreUser(context) };
}

export function backendOf(context: SwellRequestContext) {
  return new SwellBackendAPI({ context });
}

// The app's own collections, e.g. /apps/digital_downloads/reviews
export function appPath(context: SwellRequestContext, collection: string) {
  return `/apps/${context.appId}/${collection}`;
}

export function json(body: unknown, status = 200, cacheControl = "private, no-store") {
  return Response.json(body, { status, headers: { "Cache-Control": cacheControl } });
}

// Route handlers wrap their work in this: Swell's errors become their status with a message the page can show;
// anything else is logged and answered with a general message.
export async function handle(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SwellError) {
      const status = error.code === "store_user_required" ? 401 : error.status && error.status >= 400 ? error.status : 500;
      if (status >= 500) console.error(error);
      // A write the store's own rules refused carries a map of fields to messages, not words for a person
      const refused = error.body && typeof error.body === "object" && !error.body.error ? (Object.values(error.body)[0] as { message?: string } | undefined) : undefined;
      const message = refused ? (typeof refused?.message === "string" ? refused.message : "Check what you entered and try again.") : error.message;
      return json({ error: status >= 500 ? "Something went wrong. Please try again." : message }, status);
    }
    // The merchant's bucket refused something: its own message says what (a wrong key, a missing bucket)
    if (error instanceof StorageError) return json({ error: error.message }, error.status >= 400 && error.status < 500 ? error.status : 502);
    console.error(error);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

export function fail(message: string, status = 400): never {
  throw new SwellError(message, { status, code: "invalid_request" });
}

// Storefront writes must be JSON: a page on another site can't send that without a preflight the proxy never
// answers, so a forged form can't post as the shopper (the proxy attaches the shopper's account).
export async function readJson<T = Record<string, unknown>>(request: Request, maxBytes = 64_000): Promise<T> {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("application/json")) fail("Send JSON", 415);
  const text = await request.text();
  if (text.length > maxBytes) fail("Request is too large", 413);
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("Send a JSON object");
    return value as T;
  } catch (error) {
    if (error instanceof SwellError) throw error;
    fail("Send valid JSON");
  }
}

// Shared with the app's functions (functions/lib): they take a function's `req`. This gives them the same thing for a
// frontend request, so one piece of code checks access, counts downloads and signs links wherever it runs. Only what
// functions/lib reads is filled in.
export function functionReq(context: SwellRequestContext, request?: Request): SwellRequest {
  const backend = backendOf(context);
  const appId = context.appId;
  const pending: Promise<unknown>[] = [];
  const req = {
    swell: backend,
    appId,
    storeId: context.storeId,
    store: { id: context.storeId, url: "", admin_url: context.adminUrl },
    headers: request?.headers ?? new Headers(),
    session: context.accountId ? { account_id: context.accountId } : {},
    // Work a function would finish after answering (the download log): kept, and finished with settle() before the
    // route answers
    context: { waitUntil: (promise: Promise<unknown>) => void pending.push(promise.catch(() => {})) },
    appValues: (values: object) => ({ $app: { [appId]: values } }),
  } as unknown as SwellRequest;
  afterwards.set(req, pending);
  return req;
}

const afterwards = new WeakMap<SwellRequest, Promise<unknown>[]>();

// Finishes what functions/lib left for after the response. Call it before returning from a route.
export async function settle(req: SwellRequest) {
  await Promise.all(afterwards.get(req) ?? []);
}

export async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
