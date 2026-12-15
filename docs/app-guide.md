# Digital Downloads

Digital Downloads lets you sell files, links and license keys in your Swell store. After someone pays, they get an email and a private downloads page with everything they bought, and signed-in customers find every purchase in their account. You set how many times each item can be downloaded and for how long, and you can change or remove access at any time.

## How it works

| When | What the app does |
|---|---|
| An order is paid, or placed for free | Gives each digital item its access, issues license keys, and emails the buyer a link to their downloads page |
| The buyer opens the downloads page or their account | Lists their files, links and keys, with downloads left and the access period. Opening a page never counts as a download |
| The buyer chooses Download, View or Open | Checks the order isn't canceled or refunded, and that the item is within its limits. Counts and logs the download, then sends the buyer to the file (through a link that expires after 5 minutes, or an hour for files over 500 MB) or to the link |
| The order is canceled or fully refunded | Removes access and stops its license keys validating |
| A subscription is paused or ends | Pauses access to the subscription's downloads until it's active again |
| You replace a file or edit a link | Every past buyer gets the new version |

## Before you begin

- To sell links, you need nothing else.
- To upload files, you need a bucket in Amazon S3, Cloudflare R2, Backblaze B2 or Wasabi, and an access key for it. Cloudflare R2 doesn't charge for downloads, which makes it the cheapest choice.
- To show downloads in customer accounts, your storefront needs a Wave theme, or a headless storefront that uses the [account route](#for-developers). Every storefront gets the downloads email and page.

## Set up

1. Install Digital Downloads from the Swell App Store. Open it from **Products → Digital downloads**. The **Overview** page has a checklist: add a file or link, connect storage, place a test order.
2. In the app's settings, under **Delivery**, set **Downloads per item** and **Access period (days)**. Leave either empty for no limit.
3. Open a product and go to its **Digital delivery** tab. Under **Files and links**, add a link (a name and an address that starts with `https://`), or drop in a file once your storage is connected. It's included with every variant; to limit it to one, edit it and choose **Included with** (shown for products with variants).
4. Optional: to upload files, connect a bucket under **File storage**. See [Uploading files](#uploading-files).
5. Optional: to give buyers a license key, turn on **Give buyers a license key** on the same tab.
6. Optional: in the Wave editor, add the **Your downloads** block to your Account page. See [Downloads on your storefront](#downloads-on-your-storefront).
7. Optional: send buyers from checkout to a page with their downloads. See [Right after checkout](#right-after-checkout).
8. Place a test order, pay for it, and open the downloads email.

## Using Digital Downloads

### Adding files and links

Each product's **Digital delivery** tab lists its files and links. A link can go anywhere that starts with `https://`: Dropbox, Google Drive, Vimeo, Notion, a course platform or your own site. To give a file or link to one variant only, edit it and choose the variant under **Included with**. To include it with two variants, add it once for each. Drag files to change their order.

**How to use this** is shown to buyers with their downloads, on the downloads page and in their account: installing presets, fonts or a plugin, for example. **Downloads per item** and **Access period (days)** on the tab override the app's defaults for that product.

The **Files** page lists every file and link in the store, the products that deliver it and its downloads in the last 30 days.

### Uploading files

1. Create a bucket, and an access key limited to one folder of it, allowing `PutObject`, `GetObject`, `AbortMultipartUpload` and `ListMultipartUploadParts`.
2. Under **File storage** in the app settings, fill in the endpoint (like `https://s3.us-west-2.amazonaws.com`; the region is read from it), bucket, folder and access key, and save.
3. Choose **Actions → Test connection** to check the key works.
4. Drop files onto a product's **Files and links**, or drop many files at once onto the **Files** page: each file is matched to a product by its file name, SKU or address, and you confirm the matches before it uploads.

Files upload to your bucket in 16 MB parts, so large files are fine, and the bucket needs no CORS rule. The settings page masks the secret key, but admins can show it.

### Downloads on your storefront

The app adds two blocks to Wave themes. In the editor, choose **Add section → Apps**. In themes whose account section takes app blocks, Your downloads goes inside it instead, under the account's own details: select the account section and choose **Add block → Apps**, or use the one-click Add the editor offers on the Account page:

- **Your downloads.** On the Account page, it lists every product and variant the customer bought, once each (up to 100 purchases), with its files, links, license keys and the devices each key is activated on. On an order's page, it shows that order's items only. Themes made for downloads, like Pennant, place it for you.
- **Find your downloads.** For content pages, such as a help page, and the Account page. A buyer who checked out as a guest enters their email address and gets their downloads links by email. It gives the same answer whether or not the address has bought anything.

Only orders placed while signed in show their files and keys in an account. Swell lets anyone add a password to a guest's email address, so guest orders are listed by number, with **Email me these downloads**, which goes to the order's own address.

### Right after checkout

On a Wave storefront, buyers can see their files as soon as they pay, on a page of your storefront: `/downloads/order/<checkout>`. To send them there from checkout:

1. Open **Storefronts → Checkout**, then **Advanced**.
2. Turn on the receipt page, and enter your storefront's address followed by `/downloads/order/{checkout_id}`, like `https://example.com/downloads/order/{checkout_id}`.
3. Save, and place a test order.

The page shows the order's files, links and license keys, with Download buttons, for 24 hours after the order was placed; after that it points the buyer to their email or account. While a payment is still being confirmed it says so, with **Check again**. Buyers in the EU and UK agree there first when you ask them to ([EU and UK buyers](#eu-and-uk-buyers)). The page has your theme's header and footer. In the Wave editor it's under **App pages → Your downloads**, where you can change the block's settings or add sections around it. The receipt page is one address for the whole store, so with more than one storefront, choose the one most orders come from.

The emailed downloads page opens on the storefront the order came from: its verified domain, or its swell.store address. For a headless storefront, an order from the dashboard or the API, or a storefront behind a password, it opens on your swell.store address instead.

To change the words shoppers see, open the app's settings, **Storefront text**: the blocks and their messages, the page after checkout, the emailed downloads page and the page shown while a download starts. Leave a field empty for the default. Each can be translated for your store's languages. The blocks use the language the shopper is browsing in. The emailed downloads page uses the language the buyer shopped in, or else the one their browser asks for, and writes dates their way.

The app's emails are under **Settings → Notifications**, like your store's own: edit and translate their words there. Each email goes out in the buyer's language when you've translated it.

The emailed downloads page shows the logo and button color from your email branding, under **Settings → Notifications**, so it matches the email it's linked from. Without a logo it shows your store's name.

### Selling license keys

Turn on **Give buyers a license key** on a product, then choose where keys come from:

- **Generate a random key for each purchase.** Each X in **Key format** becomes a random letter or digit. Use at least 16 Xs; a shorter format falls back to the default, `XXXXX-XXXXX-XXXXX-XXXXX`. One key is issued per unit bought, or turn on **One key for the whole quantity** for a single key whose activations grow with the quantity.
- **Use keys I import.** Choose **Actions → Import license keys** and paste one key per line, for any variant or one variant. Orders are stopped at checkout when a product runs out. Store admins get an email when the keys left reach the **Low stock alert for imported keys** level, and if an order is left without keys.

**Activations per key** limits how many devices or sites a key works on. **Key valid for (days)** makes keys expire. **When a customer buys again** gives them a new key, or extends the key they have, which suits yearly renewals. Buyers can remove a device from their account to use the key on another. The **License keys** page lists every key with its status, devices and expiry.

If an order was left without keys because the imported keys ran out, import more keys, then resend the downloads email from the **Buyers** page or the order. The email includes the new keys.

To offer software updates through the [license API](#license-api), open the file on the **Files** page and turn on **This is a software package**, with its version, platform and what changed.

### Subscriptions

Files and links on a subscription product stay available while the subscription is active. They pause if the subscription is paused or ends, and come back when it's active again. A subscription canceled at the end of its period keeps access until then. Subscription license keys keep working for a grace period after the paid period, so a late renewal payment doesn't stop the software (**Grace period for subscription keys**, 7 days unless you change it). Renewal orders don't create new access or keys. Subscription keys stay valid through the paid period and are extended at each renewal.

### Releasing an update

Replace the file, or edit the link. Every past buyer gets the new version straight away. To tell them, choose **Actions → Email past buyers about an update** on the product, add an optional note, and choose whether to give them their full downloads again. Emails go out in batches of about 30 a minute.

### Managing buyers

The **Buyers** page lists every purchase, searchable by email or order number. Open one to see what the buyer has downloaded, their license keys and devices, and to:

- **Email downloads again**
- **Reset all download counts**, giving the buyer their full number of downloads again
- **Extend access** by a number of days
- **Replace link**, which makes a new downloads link and stops the old one working, if a link was shared
- **Revoke access**, which also stops its license keys validating, and **Restore access** later

The order's **Actions** menu has resend, reset, extend, revoke and restore too. Canceling an order or refunding it in full revokes access automatically. For a partial refund, revoke access if you need to. Each order and customer in the dashboard shows its downloads on a **Digital delivery** or **Downloads** tab.

### Moving from another platform

Open the **Import** page:

- **Orders from Migrate to Swell** are history, so their buyers got no downloads. **Give access** goes through them and gives each its downloads. Buyers are emailed only if you tick **Email each buyer their downloads**.
- **Buyers from another platform** (Gumroad, Payhip, SendOwl and others) come from a CSV file with a column for the buyer's email and one for the product (its SKU, address or name). Name, purchase date and an existing license key are optional. You check how each product in the file matches a product in your store, then each row becomes a paid order in your store's history, with no charge, no stock change and no order email. Importing the same file again adds nobody twice. Imported orders count as guest orders: they don't show in customer accounts, and buyers get their downloads by email or with Find your downloads.

### EU and UK buyers

Buyers in the EU, the EEA and the UK may cancel an online purchase within 14 days, unless they ask for the download right away and accept that they lose that right. To ask them, turn on **Ask EU and UK buyers to agree before their first download** under **Delivery**. The app goes by the order's billing country, or its shipping country.

Until the buyer agrees, their downloads page and account list the files without download buttons, and license keys are held back from the email. "I agree, show my downloads" unlocks everything at once and records when and where they agreed, the words they saw and their language. The order shows the date; open the purchase under **Products → Digital downloads** to see the rest. A buyer who doesn't agree gets their downloads after 14 days. Ask your own lawyer to check the wording for your store. You can change it, on the downloads page and in the blocks, under **Storefront text**.

## Settings

| Setting | What it does |
|---|---|
| Downloads per item | Downloads allowed for each file or link in a purchase. Empty means unlimited |
| Access period (days) | Days after purchase that downloads stay available. Empty means no limit |
| Ask EU and UK buyers to agree before their first download | See [EU and UK buyers](#eu-and-uk-buyers). Off unless you turn it on |
| Low stock alert for imported keys | Admins are emailed to import more when a product has this many unsold imported keys left. Defaults to 10. Generated keys never run out |
| Grace period for subscription keys (days) | How long subscription license keys keep working after the paid period, while a renewal payment is late. Defaults to 7 |
| Endpoint | The bucket's S3 API address. The region is read from it. Empty means Amazon S3 in us-east-1 |
| Bucket | The bucket's name |
| Folder | The folder uploads go into. Defaults to `digital-downloads/` |
| Access key ID, Secret access key | The key the app uploads and signs downloads with |
| Storefront text | The words shoppers see from the app, in each of your store's languages |

## Limitations

- After a buyer opens a link, they can see its address, as with any link. Use uploaded files for anything you want to keep private.
- Each file or link belongs to every variant or to one variant.
- Downloads in customer accounts need a Wave theme, or a headless storefront that uses the account route, and show only orders placed while signed in.
- Downloads links for test orders without a storefront open your live store. Check those from the order's Digital delivery tab.
- Update emails go out at about 30 a minute.

## Troubleshooting

| Problem | What to check |
|---|---|
| The buyer didn't get an email | Check the order is paid. Resend the downloads email from the Buyers page or the order |
| "This link isn't valid" | The link is incomplete, or it was replaced with **Replace link**. Resend the downloads email |
| "This download isn't set up correctly" | The link doesn't start with `https://`, or the bucket settings are missing. Check the file and **File storage** |
| An order is missing license keys | The imported keys ran out. Import more, then resend the downloads email |
| A buyer has used all their downloads | Reset their download counts from the Buyers page or the order |
| A signed-in customer's account shows an order without its files | The order was placed as a guest. They can choose **Email me these downloads** |
| Files show without buttons, with "Unlocks when you agree" | The buyer is in the EU or UK and hasn't agreed yet. See [EU and UK buyers](#eu-and-uk-buyers) |

## Uninstalling

Uninstalling stops new orders getting access, and existing downloads links stop working. Remove the storefront blocks from your theme too. Files you uploaded stay in your bucket. Access records, license keys and the download log stay on your store's records.

## For developers

**Wave themes.** Place the blocks with an `app_block` section: `{"type": "app_block", "props": {"app": "digital_downloads", "block": "downloads"}}`, or `"block": "find_downloads"`. Themes that draw their own UI can read the `downloads` data source (account scope) and post the app's storefront actions (`download`, `view`, `remove_device`, `resend_email`, `find_downloads`, `agree`), declared under `storefront` in the app's `swell.json`. Neither holds a file address: the app checks the purchase when the action is posted, then sends the browser to the file.

**Order fields.** `$app.digital_downloads.downloads_url` is the order's private downloads page, readable by the customer who placed the order through the storefront API. `access_status` is `granted` or `revoked`.

**Account route.** For headless storefronts: `GET /functions/digital_downloads/account-downloads`, called with `swell.functions.get("digital_downloads", "account-downloads")`, returns the signed-in customer's orders with their items, downloads left and license keys. Link download buttons to each order's `downloads_url`.

**Activation limits per variant.** Set `$app.digital_downloads.license_tiers` on a product to a list of `{variant_id, activation_limit}`, for example 1 site for Personal and 5 for Business. Variants not listed use the product's **Activations per key**.

### License API

`POST https://<store-id>.swell.store/functions/digital_downloads/license-api`, with your store's public key in the `Authorization` header and a JSON (or form) body:

| `action` | Body | Response |
|---|---|---|
| `validate` | `{ key, product_id?, instance_id? }` | `valid`, `status` (`active`, `revoked`, `expired`, `suspended`, or `not_activated` when `instance_id` isn't activated on a key with a limit), `activations_used`, `activation_limit`, `instances`, `tier`, `seats`, `date_expires` |
| `activate` | `{ key, instance_id, name?, product_id? }` | Records the device or site. Activating the same `instance_id` again changes nothing. Returns 409 `activation_limit` when the key is full |
| `deactivate` | `{ key, instance_id }` | Frees that activation, even on an expired or paused key |
| `check_update` | `{ key, instance_id?, current_version?, platform? }` | `update_available`, `version`, `changelog` and `package_url`, a download link for the newest software package that lasts 24 hours. Only a working key that's activated on `instance_id` (when it counts activations) gets `package_url` |

- Send `product_id` so a key for another of your products is refused (403 `product_mismatch`).
- Keys match whatever their case or spacing. Site addresses match without their scheme, `www.` or trailing slash.
- Errors return `valid: false` with `error` and `message`. Too many unknown keys in a minute returns 429 `rate_limited` with `retry_after`; keep your last good answer and try again later.

**Signed answers.** Add `"v": "2"` and a random `nonce` to get the answer signed with your store's Ed25519 key, as `{ data, sig, kid }`: `data` is the answer as base64 JSON (with your `nonce` and `issued_at` inside), and `sig` is its signature. Get the public keys with `{ "action": "keys" }`, ship them with your software, and check the signature, the nonce and the time before trusting `valid`. A local proxy then can't fake an answer.

**Collections.** `apps/digital_downloads/grants` holds each order item's access, `license-keys` the keys, and `download-events` the download log.

## Support

Email [support@swell.is](mailto:support@swell.is).
