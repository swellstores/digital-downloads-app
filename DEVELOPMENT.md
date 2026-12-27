# Developing Digital Downloads

## Layout

| Path | What's there |
|---|---|
| `models/` | `products.json` and `orders.json` extend the standard models under `$app.digital_downloads`. The app's own collections: `grants` (one buyer's access to one order item), `license-keys`, `download-events` (the download log), `notify-jobs` (queued update emails), `tickets` (60-second download tickets), `sends` (the email throttle log), `rate-limits` (license API failures) and `signing-keys` (the Ed25519 keys license answers are signed with). |
| `content/` | The product, order and customer tabs (each a `component` field), their actions, and the nav link to the app's pages. |
| `settings/` | Delivery defaults and EU consent, license keys, file storage, and Storefront text (the localized words of the storefront blocks). |
| `notifications/` | Downloads ready (orders), Download updated (grants) and License keys running low (products, admins). Each is sent only by the app with `$notify`; `conditions: {id: null}` stops automatic sends. The email body is inline in each JSON file (`content.html.data`), not a separate `.tpl`: a store installing a version creates the notification from the `.json` and `.tpl` configs at the same time, and the `.tpl` loses, leaving a blank body. |
| `functions/` | Event handlers, the downloads page and license API, the storefront data and actions (`storefront.ts`), admin actions, and the update-email batches (`notify-batch`, run on the notify job's `date_next_batch` schedule, with a 6-hourly `notify-sweep` that restarts a lost one). Shared code is in `functions/lib/`. |
| `frontend/` | Swell-managed `swell-vinext`: the admin pages (Overview, Files, Buyers, License keys, Import) built with Swell UI, their `/app-api/admin/*` endpoints (uploads pass 16 MiB parts on to the merchant's bucket, so buckets need no CORS rule), the storefront routes behind the app proxy (`/app-api/storefront/*`: the downloads page, the file ticket route, and the blocks' data), and `public/embed.js`, the script of the storefront blocks. Server code reuses `functions/lib/` through `lib/swell.ts`. |
| `components/` | The dashboard's product, order and customer fields (Preact). |
| `test/` | Vitest unit tests, run in workerd against an in-memory fake of the Swell API (`test/helpers/fake-swell.ts`). |
| `docs/app-guide.md` | Draft of the developers.swell.is app guide. |
| `design/listing/` | Sources for the App Store icon and cover. `sh design/listing/render.sh` rebuilds them into `assets/` with headless Chrome. It also redraws the gallery images as they were in version 1: discard those, the ones in `assets/screenshots/` show the app as it is now. |

## Running and deploying

```bash
npm install --legacy-peer-deps
npm test
npm run typecheck
swell app push
```

- `--legacy-peer-deps` works around an npm resolver bug with Vitest's optional peer dependencies.
- `overrides` in package.json moves sharp and undici, which miniflare pins, to versions with security fixes. Remove them once miniflare depends on those versions.
- Push with CLI 2.9.45 or later: earlier versions refuse the `page` scope of the `order` data source.
- The frontend is built and hosted by Swell; `swell app push` deploys it. `cd frontend && npm run typecheck` checks it (it runs `cf-typegen` first).
- `embed.js` is cached by URL for hours: bump `?v=` in `swell.json` `storefront.embeds.script` when it changes.
- After changing only files in `functions/lib/`, push with `swell app push functions --force`. The CLI only notices changes to top-level function files.
- The CLI's local JSON schema validation predates JSON Schema 2020-12. Validate manifests against `schema-api-server/app-schemas/schema` instead.

## Platform behavior the code depends on

- **Email links can't send an API key.** Without one, the storefront gateway finds a function only by the installed app's ObjectId, not its slug, so links use `/functions/<app ObjectId>/downloads`. The id comes from `GET /settings/digital_downloads`. Requests without a key reach only the live environment; to open a test-environment link, send `Swell-Env: test`.
- **Functions can't return file bytes.** Responses are decoded as UTF-8 and cut at 75 KB, so every download is a 303 redirect: to a presigned bucket URL valid for 5 minutes, or to the link.
- **Route caching.** Public GET routes are cached for 5 seconds by default; the downloads and account routes set `cache.timeout: 0`.
- **Query strings.** Function GET queries are sent as query strings, so `null` becomes the string `"null"` and matches nothing. Match missing fields with `$exists: false`, and leave optional ids out of writes instead of setting them to null. The test fake rejects null in queries.
- **`$inc` is the only safe claim.** `unique` is checked before insert, not enforced by an index. Pool keys are claimed by applying `$inc` to `claims`; only the caller that gets back 1 owns the key.
- **Order writes are expensive.** Each one runs the order's formulas and every installed app's `order.updated` handlers. A notification only goes out with a write that changes the record, so the downloads email is sent in the same write that stores the link, and update emails are sent from grants rather than orders.
- **Functions time out after 10 seconds**, and a Worker opens at most 6 connections at once. The order handler loads in parallel and grants items and keys side by side; each update-email batch stops starting sends after 5 seconds, saves its place and schedules the next batch a minute later.
- **The admin endpoints check `Swell-Context`.** The dashboard proxy signs it as an ES256 JWT from `https://swell.store` (keys at `/.well-known/jwks.json`), and its `admin` claim is set only for a signed-in admin. The `_swell_admin_session` cookie that older docs describe can't be checked with an app's token, and the proxy marks it as temporary.
- **The app proxy.** `/.swell/apps/digital_downloads/<path>` on a storefront host forwards to `frontend/app-api/storefront/<path>` with a signed context naming the store, storefront and signed-in account. It doesn't run for storefronts behind a password or with the proxy turned off; their links use `/functions/<app ObjectId>/downloads`.
- **Swell marks orders placed while signed in `guest: true`**, and the order loses `account_logged_in` on create; the order's cart keeps it. `functions/lib/signed-in.ts` reads the carts to tell signed-in orders from guest ones. An order's storefront is `channel.storefront_id`.
- **Installed apps start with empty settings.** Defaults in `settings/*.json` only show in the form, so the code applies them when a value is unset.

## Known platform issue

`before:`/`after:` hooks, including the key pool check in `license-guard.ts`, can stop running on some API processes after a deploy. In schema-api-server, hook functions are cached per process with no expiry, and a function change clears the cache only in the process that handled it (`server/model.js`, the `admin.functions` case, which sends no `Peers` update). Orders that slip past the check still get access, and admins are emailed about the missing keys.

## Dashboard quirks

- The order tab doesn't refresh after an action from the order's Actions menu. Reload the page.
- A model rule refuses link deliverables without an `https://` URL, whatever writes them.

## Verified on swell-apps (test environment)

2026-12-02, version 2.0 on the Pennant test storefront: a signed-in purchase shows in the Your downloads block on the account and order pages; View and Download go through a ticket to the file; the emailed page opens on the storefront's domain and its forms deliver the files; EU consent holds the files back until the buyer agrees, in the account or on the emailed page; the Buyers page, uploads in 16 MiB parts and the CSV import work in the dashboard.

2026-10-06, version 1.0:

- A paid or free order gets its access, generated or pool keys and private link, and the email goes out in the same order write.
- The downloads page loads through the gateway without an API key. Button posts come back as 303 redirects; downloads are counted with `$inc`, logged with the client IP, and stopped at the limit.
- Canceling or fully refunding an order revokes access and keys.
- The license API validates, activates up to the limit, deactivates and refuses unknown keys.
- The key pool check stops orders a pool can't cover, and an order for the last key claims it.
- Every product and order action runs from the dashboard, and the menus show only the actions that apply.
- Update emails reach each order with active access once, skipping revoked, unpaid and other products' orders.

Not yet checked live: subscription pause and resume, the thank-you page (`storefront.pages` `order`), and the License keys page with real keys.
