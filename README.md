# Digital Downloads

Sell files, links and license keys with Swell. After someone pays, they get an email and a private downloads page with everything they bought, and their account lists every purchase. You decide how many times each item can be downloaded and for how long, and you can change or remove access at any time.

**Buyers never see where your files really live.** Every download is checked first: the order must not be canceled or refunded, and must be within its limits. The download is counted, and only then is the buyer sent on. Uploaded files open through a short-lived link (5 minutes, or an hour for very large files), so a shared link is soon useless.

## On your storefront

- **The downloads email and page** work for every order, whatever storefront you sell through. The page opens on the storefront the order came from: its verified domain, or its swell.store address. Orders placed elsewhere (a headless site, the dashboard, the API, or a storefront behind a password) link to the app's page on your swell.store address instead.
- **"Your downloads" block.** In the Wave editor, open the Account page and add it inside the account section (**Add block → Apps → Your downloads**), or as a section of its own (**Add section → Apps**) in themes whose account section doesn't take app blocks. Signed-in buyers see each product (and variant) they bought once, with its files, links, license keys and devices, for up to 100 purchases. On an order's page, the same block shows that order only. Themes made for selling downloads, like Pennant, place it for you.
- **"Find your downloads" block.** Put it on a content page, such as a help page, or the account page. Buyers who checked out as guests enter their email address and get their downloads links by email. The answer is the same whether or not the address bought anything.
- **Storefront text.** Every word shoppers see in these blocks and on the emailed downloads page can be changed under **Settings → Storefront text** and translated for your store's languages. The downloads page shows the buyer's language, and the logo and color from your email branding (**Settings → Notifications**).

Orders placed as a guest never show their files or keys in an account, because Swell lets anyone add a password to a guest's email. The account lists those orders by number, with "Email me these downloads", which goes to the order's own address.

## Setup

The app's **Overview** page has a checklist for steps 2, 3 and 5.

1. **Set your defaults.** In the app's settings, under **Delivery**, choose how many downloads each item allows and for how many days. Leave either empty for no limit.
2. **Add what you sell.** Open a product and go to its **Digital delivery** tab. Add a link (Dropbox, Google Drive, Vimeo, Notion, or any `https://` address) or upload a file. To give a file to buyers of one variant only, edit it and choose the variant under **Included with**. To upload many files at once, drop them on the app's **Files** page: each file is matched to its product by file name, SKU or address.
3. **Optional: connect file storage** to upload files (see below).
4. **Optional: license keys.** On the product's Digital delivery tab, turn on **Give buyers a license key**, then either generate a random key for each purchase or sell keys you import.
5. **Place a test order.** Pay for it, open the email and the downloads page, and try a download.

### Connecting file storage

Uploaded files are stored in your own S3-compatible bucket: Amazon S3, Cloudflare R2, Backblaze B2 or Wasabi. They upload in 16 MB parts, so file size isn't limited, and the bucket needs no CORS rule. Cloudflare R2 is the cheapest choice for downloads because it doesn't charge for them.

1. Create a bucket, and an access key that can only reach one folder of it, allowing `PutObject`, `GetObject`, `AbortMultipartUpload` and `ListMultipartUploadParts`.
2. Fill in **File storage** in the app settings: the endpoint (like `https://s3.us-west-2.amazonaws.com`; the region is read from it), bucket, folder and access key. Save, then choose **Actions → Test connection**.

The settings page masks the secret key, but your admins can show it, so use a key limited to that folder.

## The app's pages

- **Overview:** the setup checklist, sales and downloads at a glance, recent purchases and the most downloaded files.
- **Files:** every file and link, with the products that deliver it and its downloads in the last 30 days. Upload, replace or add links here.
- **Buyers:** every purchase, searchable by email or order number, with its download log. Email the downloads again, reset download counts, extend access, replace a shared link, or revoke and restore access.
- **License keys:** every key with its status, devices and expiry.
- **Import:** give past buyers their downloads when you move to Swell (see below).

The product, order and customer pages in the dashboard also show a **Digital delivery** or **Downloads** tab with the same information.

## Moving from another platform

- **Orders brought over with Migrate to Swell** are written as history, so they got no downloads. On the **Import** page, **Give access** goes through them and gives each its downloads. Buyers are emailed only if you tick **Email each buyer their downloads**.
- **Buyers from a platform Migrate doesn't read** (Gumroad, Payhip, SendOwl and others) come from a spreadsheet (CSV) with each buyer's email, the product (its SKU, address or name), and optionally their name, purchase date and the license key they already have. Each row becomes a paid order in your store's history, with no charge and no order email, and gets its downloads. Importing the same file again adds nobody twice. Imported orders count as guest orders, so they don't show in customer accounts; buyers use their email or Find your downloads.

## Selling license keys

- **Generated keys** are created at purchase, one per unit bought, using the key format on the product. Turn on **One key for the whole quantity** to give a single key whose activations grow with the quantity bought.
- **Imported keys** come from a list you paste in with **Actions → Import license keys**. They can be for any variant or for one variant only. When a product runs out, orders for it are stopped at checkout, and store admins get an email when the keys left reach the **Low stock alert for imported keys** level.
- Set **Activations per key** to limit how many devices a key works on, and **Key valid for** to make keys expire. Buyers can remove a device from their account to use the key on another.
- **When a customer buys again**, they get a new key, or, if you choose **Extend the key they have**, their key stays the same and its expiry moves on. Use this for yearly renewals.
- To mark a file as a software update, open it on the **Files** page and turn on **This is a software package**, with its version, platform and what changed.

Your software checks keys with the license API: `validate`, `activate`, `deactivate` and `check_update`. Answers are signed with your store's key, so a local proxy can't fake "valid", and failed checks are rate limited. `check_update` returns the latest version and a download link that only works for an activated key. See the app guide for details.

## Subscriptions

Digital items on a subscription product stay available while the subscription is active. They pause if the subscription is paused or ends, and come back when it's active again. A subscription canceled at the end of its period keeps access until then, License keys for a subscription stay valid through the paid period plus a grace period for late renewal payments (7 days unless you change it), and are extended at each renewal.

## Updating what you sell

Buyers always get your latest version: their access points at the file or link, not at a copy of it. Replace a file or edit a link, and everyone's existing downloads use the new one straight away. To tell past buyers, choose **Actions → Email past buyers about an update** on the product. You can add a note, and choose to reset their download counts so they can download the new version.

## EU and UK buyers

Buyers in the EU, the EEA and the UK may cancel an online purchase within 14 days, unless they ask for the download right away and accept that they lose that right. Turn on **Ask EU and UK buyers to agree before their first download** under **Delivery** to ask them. The app goes by the order's billing country (or the shipping country).

Until the buyer agrees, the downloads page and their account list their files without download buttons, and license keys are held back from the email. One click on "I agree, show my downloads" unlocks everything and records when and where they agreed; the order shows the date. A buyer who doesn't agree gets their downloads after 14 days. Have your own lawyer check the wording for your store.

## Things worth knowing

- **Opening the downloads page never uses up a download.** Only the Download or Open buttons count, and a second click within 30 minutes isn't counted again, so email security scanners and retries can't use up a buyer's downloads.
- **Links are only as private as where they point.** After a buyer opens a link, they can see its address, as with any link. Use uploaded files for anything you want to protect.
- **One variant per file or link.** To include a file with two of a product's variants, add it once for each.
- **Test orders.** Downloads links for orders placed on a test-mode storefront open in test mode. Links for test orders without a storefront open your live store, so check those from the order's Digital delivery tab.
- **Update emails go out in batches** of about 30 a minute.

## For theme developers

Wave themes get the blocks above with no code: place them with an `app_block` section (`"app": "digital_downloads"`, `"block": "downloads"` or `"find_downloads"`). Themes that draw their own UI can read the `downloads` data source (account scope) and post the app's storefront actions instead; see `storefront` in [swell.json](swell.json). Neither ever holds a file address: download buttons post an action, and the app checks the purchase before sending the browser to the file.

Products can also set a different activation limit for each variant (for example 1 site for Personal, 5 for Business) through the API: `$app.digital_downloads.license_tiers`, a list of `{variant_id, activation_limit}`.

Headless storefronts can call `swell.functions.get("digital_downloads", "account-downloads")` for the signed-in customer's orders, and link each to its order's downloads page (`$app.digital_downloads.downloads_url`).

Development setup is in [DEVELOPMENT.md](DEVELOPMENT.md).

## Support

Email [support@swell.is](mailto:support@swell.is).

## License

MIT. See [LICENSE](LICENSE). Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
