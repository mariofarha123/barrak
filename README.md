# Barrak

A plain HTML, CSS, and JavaScript storefront and staff dashboard for the Barrak pastry and coffee shop. Bootstrap powers the responsive layout and components. The preview includes the 228 items and 16 categories from `Merged_Items_and_Categories.xlsx`.

## Local preview

```powershell
node scripts/serve.mjs
```

Open <http://127.0.0.1:3000/> for the customer site and <http://127.0.0.1:3000/admin/> for the staff dashboard. Open both in the same browser profile. The preview reads `data/catalog.json` and shares catalog changes, orders, points, and redemptions across both tabs. Bootstrap, Bootstrap Icons, and the theme fonts load from their CDNs.

1. Sign in on the customer site with a first name, last name, and phone number. Use the same phone number to return to the same preview account. Lebanese local numbers and their international equivalents use the same account key.
2. Place a pickup order. In staff **Orders**, open it using the order code or customer details and choose **Mark completed**. The points become available for the phone number attached to the order.
3. Redeem a reward on the customer site and check its code under **Order & reward activity**. In staff **Orders**, match the code and choose **Mark collected** after handing over the item.

Preview settings are 10 points per item on completed pickup orders, with Espresso for 30 points, Basbousa for 40, and Knefe for 60. These settings live in `assets/js/data.js`. Reward claims immediately deduct points and the store fulfills them using the reference code. The preview stores profiles and activity in the browser and keeps the signed-in profile for the current tab. It uses phone numbers as local identifiers without SMS verification. Previous preview orders without a phone remain visible to staff and are unassigned to customer accounts. [Lebanon numbering plan](https://www.ituob.org/issues/1213-en/)

In staff **Orders**, open an order to cancel it while it is open or delete it permanently. Cancelling a pickup clears pending points. Cancelling an uncollected reward returns the spent points. Deleting an order removes it from both order histories and preserves any completed points transaction.

## Connect the staff dashboard to Google Sheets

These steps deploy the staff catalog and counter-order dashboard. The customer loyalty flow currently uses the shared browser preview and will need a database before it can work across separate devices.

1. Upload the original workbook to Google Drive, open it in Sheets, and choose **File → Save as Google Sheets**. Keep the `Merged Items` and `Categories` sheet names and column headers.
2. Run `node scripts/build-apps-script.mjs`. In the converted Sheet, open **Extensions → Apps Script**. Copy the generated `dist/apps-script/Code.gs` into the script editor and create an HTML file named `Admin` with the contents of `dist/apps-script/Admin.html`. In project settings, enable **Show "appsscript.json" manifest file in editor** and copy in the generated manifest.
3. Under **Project Settings → Script Properties**, set `SPREADSHEET_ID` to the ID between `/d/` and `/edit` in the Google Sheet URL.
4. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Only myself** for the owner-only admin. Authorize access to Sheets when prompted.
5. Open the deployment URL with `/admin` after `/exec`. The dashboard should show **Google Sheets** in the header. After changing application files, regenerate the bundle and update the existing deployment to a new version.

In **Catalog → Add item**, enter a name and category and optionally choose a photo from your device. Click an existing item's photo to upload a replacement or remove the current photo. Files can be JPEG, PNG, or WebP and up to 15 MB. The browser resizes catalog photos for the dashboard. Preview uploads are saved in the current browser.

The deployed admin stores uploads in a private **Barrak Item Photos** folder in the script owner's Google Drive and saves the file reference in `ItemOnlinePicture` on the `Merged Items` sheet. After updating an existing deployment, authorize Google Drive access for the new manifest. Previously saved image links continue to display. Removing a photo clears its link to the item. The uploaded file stays in Drive. Apps Script assigns the next numeric item ID and adds an `AdminRequestID` column on first use to prevent duplicate items on a retry. [Apps Script Drive service](https://developers.google.com/apps-script/reference/drive/drive-app)

Saving an order creates an `Orders` sheet on first use, with the headers `OrderID`, `SavedAt`, `Status`, and `Items` in that order. The dashboard shows the latest 100 saved orders. Cancelling an open order updates its status in Sheets. Deleting an order permanently removes its row from Sheets. Selling prices and payments are outside this version.

See [Google's workbook conversion instructions](https://support.google.com/docs/answer/9331167) and [Apps Script web app deployment guide](https://developers.google.com/apps-script/guides/web).

## Customer backend design for the next phase

**Identity and deployment.** Keep the current staff deployment owner-only during development. For customer access, add SMS verification through Firebase Authentication and have Apps Script validate the resulting ID token with the configured project's Identity Platform account lookup. Use the returned account ID and verified phone to resolve the customer. Require a verified identity and a server-managed staff role for catalog changes, order management, and access to customer records. Apply these checks to every server function before deploying a customer-accessible web app. Keep the Sheets workbook private. [Firebase phone sign-in](https://firebase.google.com/docs/auth/web/phone-auth) · [Identity Platform account lookup](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/lookup) · [Apps Script web apps](https://developers.google.com/apps-script/guides/web)

| Sheet | Records and keys |
| --- | --- |
| `Customers` | Internal customer ID, verified identity ID, unique E.164 phone stored as text, first name, last name, and timestamps. The verified phone finds the customer, and internal IDs keep older orders linked if a verified number is changed. |
| `Merged Items` and `Categories` | Existing catalog and category IDs. The server resolves orders against this catalog. |
| `Orders` and `OrderLines` | Stable order ID, public pickup code, customer ID, phone and name at order time, kind, status, request ID, timestamps, and item and quantity snapshots. Backfill new columns alongside the existing staff order format before switching writers. |
| `LoyaltyLedger` | Immutable point credits, reward debits, and refunds with an order ID, customer ID, unique transaction key, timestamp, and actor. Available balance comes from posted entries. An open pickup shows estimated pending points. |

**Order and points flow.** Place orders through a single Apps Script writer. Validate the session, items, and quantities, then save order and line records with a retry-safe request ID. Staff views read the shared queue and refresh while open. Completion writes the points credit once. Claiming a reward checks the balance and records the debit and redemption together. Cancelling an uncollected reward writes one refund. Deleting an order from the operational queue preserves the linked ledger entries. Serialize writes with a script lock and use atomic Sheets batch updates for changes across sheets. [Apps Script LockService](https://developers.google.com/apps-script/reference/lock/lock-service) · [Google Sheets batch updates](https://developers.google.com/workspace/sheets/api/guides/batch)

**Release checks.** Test SMS and reCAPTCHA on the intended storefront domain before starting the live rollout. For an Apps Script-hosted storefront, use HTML Service and `google.script.run` for authenticated calls. Verify the flow on a customer phone and separate staff browser, including account isolation, duplicate submissions, simultaneous reward claims, and cancellation or deletion affecting points exactly once. Start live balances from verified records and review any existing orders before linking them to a phone number. [HTML Service calls](https://developers.google.com/apps-script/guides/html/communication)

## Project layout

| Path | Purpose |
| --- | --- |
| `admin/index.html` | Dashboard layout and Bootstrap components |
| `assets/css/theme.css` | Reusable brand palette, fixed pixel typography classes, and component styles |
| `assets/css/admin.css` | Dashboard layout and responsive styles |
| `assets/css/shop.css` | Customer site layout and responsive styles |
| `assets/js/admin.js` | Catalog, photos, and order interface |
| `assets/js/shop.js` | Customer menu, cart, points, and reward activity |
| `assets/js/data.js` | Google Apps Script adapter, shared preview data, and reward settings |
| `apps-script/` | Sheets-backed server and manifest |
| `index.html` | Customer site |

## Storefront styling

The storefront uses Barrak’s own photos. The menu uses text rows while individual product photography is pending. Staff manage photos and orders from the catalog table. [Barrak on Instagram](https://www.instagram.com/barrak_dea/)

| Storefront photo | Original post |
| --- | --- |
| `barrak-instagram-tray.jpg` | [Barrak serving tray](https://www.instagram.com/barrak_dea/reel/DgSVrUPMpLj/) |
| `barrak-instagram-cake.jpg` | [Chocolate cakes at Barrak](https://www.instagram.com/barrak_dea/p/DhI1b0HJR6K/) |
| `barrak-instagram-coffee.jpg` | [From the Barrak counter](https://www.instagram.com/barrak_dea/reel/Dg21jDvxYMv/) |
