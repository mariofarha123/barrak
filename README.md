# Barrak

A plain HTML, CSS, and JavaScript storefront and staff dashboard for the Barrak pastry and coffee shop. Bootstrap powers the responsive layout and components. Text is set in Montserrat, and the icons are Phosphor Icons. The preview includes the 228 items and 16 categories from `Merged_Items_and_Categories.xlsx`.

## Local preview

```powershell
node scripts/serve.mjs
```

Open <http://127.0.0.1:3000/> for the customer site and <http://127.0.0.1:3000/admin/> for the staff dashboard. Open both in the same browser profile. The preview reads `data/catalog.json` and shares catalog changes, orders, points, and redemptions across both tabs. Bootstrap, Bootstrap Icons, and the theme fonts load from their CDNs.

In the browser preview, the admin opens without a sign-in, both locally and on static hosting such as GitHub Pages. When the site is connected to Google Sheets, the admin asks for username `admin` and its password. Use **Change password** in the admin header to update it. Changing the password ends the other admin sessions.

The preview stores orders, accounts and points in one browser profile. The country selector defaults to Lebanon (+961). The storefront and cashier dashboard save phone numbers in the same international format. On the connected website, customers sign in with their phone number and a PIN. [Lebanon numbering plan](https://www.ituob.org/issues/1213-en/)

With a website server, look up the phone number in **Customers** and choose **Set up customer sign-in**. Confirm the number with the customer in person before issuing the code. The customer chooses **Create account** on their phone and enters the same number, their name, the code and a password of at least 15 characters. Codes work once and expire after 15 minutes. For an existing account, choose **Reset customer password** and have the customer select **Forgot password?**. A password reset ends old sign-ins and keeps the saved name, points and order history.

## Order and loyalty flow

| Situation | What staff and the customer do |
| --- | --- |
| Phone order | The customer signs in with their phone and places a pickup order. **Orders** shows it as **New** with the customer's name, phone, and items. Staff choose **Start preparing**, then **Mark ready**. The customer can follow progress in **My orders**. Staff choose **Mark collected** after handing over the paid order. |
| Pickup changes | Staff open **Orders → View → Edit order** to add or remove items or change quantities before collection. Saving updates the customer’s order and pending points. Changes to a ready pickup move it back to **Preparing**. |
| Counter sale | In **Catalog**, the cashier adds items and chooses **Complete sale** after payment. The saved sale then offers **Add points**. Enter a phone number and choose **Credit points**, or skip it. Staff can reopen a completed sale without a phone in **Orders** and add points later. Points go only to a number that has a customer account, meaning the customer signed up on the website with that number. Otherwise the dashboard shows **No account for this number** and credits nothing. |
| One-off item | The cashier chooses **One-off item** in **Current order** and enters a name and USD selling price, with an optional photo and details. It adds one to the sale. The cashier can adjust the order count in **Current order**. The photo stays in the staff order details. |
| Points redemption | The customer gives their phone number at the counter. In **Customers**, the cashier looks up the number, enters the points agreed with the customer, and confirms **Redeem points** when handing over the gift. The system records the point deduction and a redemption reference. The cashier handles the gift in person. The customer sees the same reference under **My orders**. |

Customers open **My orders** from the site header: pickups in progress show a Received → Preparing → Ready → Collected tracker above the order history. Staff can look up a phone number in **Customers** to see that number’s order history alongside its points balance. Both views let you load older entries.

**Stamp card.** In **Shop visits**, staff set how many stamps earn a gift (7 by default, up to 20) and an optional gift description for customers. The gift is named on the customer’s stamp card and rewards panel, and an open customer page picks up a change on its next refresh. Customers see an empty card with 7 stamps from their first sign-in, even before staff save their own settings. Then they download the counter QR from the hosted site, or upload a QR image that opens the same check-in link. A customer scans the QR in the shop with their phone camera. If they are signed in, a stamp is added straight away; otherwise they sign in first. Each customer account gets one stamp per Beirut calendar day, however many times they scan. Customers see their stamps next to their points and in **Your rewards**. A full card stops filling and shows **Gift ready**. The cashier looks up the phone number in **Customers** (or finds the customer in **Shop visits**), chooses **Give gift**, enters the gift they handed over, and confirms. The card then starts again from zero. **Shop visits** also lists each customer's lifetime visits and gifts. Use the published site to generate the QR for phones on other devices.

**Spin the wheel.** In **Spin the wheel**, staff set up 2 to 12 slices. Each slice is a prize or **No prize** and has a chance in whole percent. The chances must add up to 100%. A prize can also have a stock, meaning how many can be won until staff reset spins. Leave the stock empty for no limit. When a prize runs out, its chance moves to the slices that are still open. Staff also choose how many days a prize code stays valid (7 by default, up to 90) and save. **Show the wheel to customers** takes effect as soon as it is switched: switching it on saves the wheel and every signed-in customer sees **Spin the wheel** above the menu (an open page picks it up on its next refresh). Each phone number gets one spin until staff reset spins. A customer who has already spun sees **You’ve had your spin** with their result instead. Reloading, signing in again, using another phone, or sending two requests at once does not give another spin. Apps Script picks the result. The browser only animates the wheel to the result it receives. A winner gets a six-character prize code and an expiry date. Unused prizes stay under **Your rewards → Wheel prizes**. The dashboard's **Link for posters and QR codes** opens the site with `?spin=1`, which asks the customer to sign in and then opens the wheel. At the counter, the cashier enters the code under **Give a prize** (letter case, spaces, and dashes are ignored), checks the prize and customer, and confirms **Prize given**. The cashier can also look up the phone number in **Customers**, which shows the points, stamp card, wheel prize, and orders together, and choose **Give prize** there. A code works once. **Reset spins** lets every phone number spin once more and restarts the stock counts. Codes won before the reset stay valid until they expire. **Spins** lists every spin with search and a status filter. The refresh button at the top of the dashboard reloads every section at once: menu, orders, exchange rate, the customer being looked up, shop visits and the wheel. An order being built and unsaved edits stay as they are.

On phones and small tablets, the dashboard moves its navigation to a tab bar at the bottom of the screen. In **Catalog**, the current order collapses into a bar above the tab bar. Tap it to open the order as a sheet.

Barrak awards 1 point for every full USD 1 of the order total (USD 5.50 gives 5 points) when a pickup is collected or when a customer account's phone number is credited for a completed counter sale. The rate lives in `assets/js/workflow.js` and is included in the Apps Script bundle. Cancelling a pending pickup clears its estimated points. Deleting a finished order removes it from the order list and preserves the completed points entry. Older preview reward claims can still be collected or cancelled by staff.

To delete a customer, look them up in **Customers** and choose **Delete customer**. This removes their account, points, stamps and unused wheel prizes and signs them out. Past orders and collected prizes stay without the name and phone number. A customer with an active order can be deleted once that order is completed or cancelled. The same number can create a new account later.

To start fresh after testing, open **Extensions → Apps Script**, run `previewTestData` and read the log. If everything listed is test data, run `clearTestData` within 15 minutes. It saves a backup copy of the Sheet in Google Drive, then removes every customer, order, point, stamp and wheel spin. The menu, exchange rate, stamp card, shop QR code and wheel settings stay.

Only available points can be redeemed. The cashier can reopen the same phone lookup after a lost confirmation to retrieve the receipt or retry the original deduction. The system checks the balance again when staff confirm the deduction.

## Connect the site to Google Sheets

The published site can stay on GitHub Pages and talk to Google Sheets directly.

1. Upload `Merged_Items_and_Categories.xlsx` to Drive, open it and choose **File → Save as Google Sheets**. Keep the sheet names and headers, and keep the workbook private.
2. Run `node scripts/build-apps-script.mjs`. In the converted workbook, open **Extensions → Apps Script** and replace the contents of `Code.gs` with `dist/google-sheets/Code.gs`. Under **Project Settings**, turn on **Show "appsscript.json" manifest file in editor**, then replace that file with `dist/google-sheets/appsscript.json`.
3. Run `setupBarrak` in the editor and allow access. The execution log shows the temporary admin password.
4. Choose **Deploy → New deployment → Web app**, executed as **Me** with access for **Anyone**. Put the `/exec` URL in `api` in `assets/js/config.js` and publish the site.
5. Sign in at `/admin/` with username `admin` and the temporary password, then choose your own. Save the stamp card and the wheel again, and print the new QR codes.

After changing the backend, paste the new `Code.gs` and choose **Deploy → Manage deployments → Edit → New version** to keep the same URL. When a file in `assets/` changes, raise the `?v=` number in `index.html` and `admin/index.html` so browsers load the new copy.

**Speed.** The script reads each group of sheets in one request and keeps a copy in the script cache for up to 5 minutes. Every change made through the website replaces that copy, and so does editing a cell in the Sheet. Deleting a whole row by hand can take up to 5 minutes to show. Orders, stamps, spins and points always check the Sheet itself before saving. The website also keeps the last menu and dashboard on the device so they open at once, then refreshes them. Signing out removes that copy.

Customers choose **Create account** and enter their phone number, name and a PIN of 4 to 6 digits. They stay signed in on that browser for 90 days. Phone numbers are not verified by SMS. Five wrong PINs lock sign-in for that number for 15 minutes. For a forgotten PIN, staff confirm the number in person, look it up in **Customers** and choose **Reset customer PIN**. The customer enters the one-time code under **Forgot PIN?** and chooses a PIN of 4 to 6 digits. Admin sign-ins last 12 hours. If the admin password is lost, run `resetAdminPassword` in the Apps Script editor. Open pages refresh about every 20 seconds.

## Use a website server instead

This is an alternative to the direct connection above. Leave `api` empty in `assets/js/config.js`. Here customers use a password and a cashier setup code.


1. Open the original workbook in Drive and choose **File → Save as Google Sheets**. Keep the `Merged Items` and `Categories` names and headers. Keep the workbook private. [Google’s workbook conversion instructions](https://support.google.com/docs/answer/9331167)
2. Run `node scripts/build-apps-script.mjs`. In the converted workbook, open **Extensions → Apps Script** and paste the two generated files from `dist/google-sheets/`. Enable the advanced Sheets service. Enable the Sheets API for the Cloud project if you use a standard Cloud project. [Apps Script advanced services](https://developers.google.com/apps-script/guides/services/advanced)
3. Set the script properties below under **Project Settings → Script Properties**.
4. Deploy the script as a web app executed as **Me**, available to **Anyone** where your Workspace permits it. Use its `/exec` URL for the website server. With the gateway key configured, the script serves the JSON data API. Staff use `/admin/` and customers use `/` on the website. [Apps Script Web Apps](https://developers.google.com/apps-script/guides/web)
5. Run `node scripts/serve.mjs` on a Node.js host with HTTPS and these server-only environment variables. The local Node.js server can also run the admin with browser preview data.

| Script property | Value |
| --- | --- |
| `SPREADSHEET_ID` | The ID between `/d/` and `/edit` in the converted workbook URL |
| `STAFF_EMAILS` | Comma-separated Google accounts for direct script-owner access |
| `BARRAK_GATEWAY_KEY` | A random secret of at least 32 characters shared with the website server |

| Website server variable | Value |
| --- | --- |
| `BARRAK_APPS_SCRIPT_URL` | The Apps Script web app's `/exec` URL |
| `BARRAK_GATEWAY_KEY` | The same private value configured in Script Properties |
| `BARRAK_STAFF_ACCESS` | Initial password for `admin` when there is no credentials file yet. Minimum 8 characters. The changed password takes precedence on later starts. |
| `BARRAK_STAFF_CREDENTIALS` | Optional path on a private persistent volume for the admin password hash. Defaults to `.barrak/staff-credentials.json` in the server account’s home directory. |
| `BARRAK_SITE_ORIGIN` | The HTTPS website origin, without a path or trailing slash. A loopback HTTP origin works for testing. |
| `BARRAK_HOST`, `BARRAK_PORT` | Optional listener address and port, defaulting to `127.0.0.1:3000` |
| `BARRAK_TRUSTED_PROXY` | Optional IP address of the direct reverse proxy. Configure it only when that proxy appends the client address to `X-Forwarded-For` and the app is protected from direct internet access. |

The website forwards requests to Apps Script using the server-only key. Cashiers and customers sign in on the website. Customer passwords are hashed on the server before anything is sent to Sheets. The points balance and pickup history stay with the phone number after sessions expire. The open storefront, staff pickup queue, and open customer lookup refresh about every eight seconds and on return to the page. The lookup and storefront show available points and pending pickup points separately.

On the public host, redirect HTTP to HTTPS at the reverse proxy and keep the Node.js listener behind it. The app checks the website origin and requires the right session for protected calls. It also limits requests and sign-in attempts. Test account setup, sign-in and photo uploads through the real domain before rollout.

The customer menu and cashier catalog use the `Buy` column in `Merged Items` for USD selling prices. The customer menu shows USD only. Staff can save a shared LBP-per-USD rate in **Exchange rate**, and the cashier catalog shows each item's LBP equivalent at that rate. Google Sheets stores it in the **Exchange Rate** tab. Before the first save, each item uses its `BlackRate` from `Merged Items`. The browser preview saves rate changes in the current browser profile.

In **Catalog → Add item**, enter a name, category and USD selling price. You can add staff notes and a photo from your device. The pencil opens one editor for the name, category, price, photo, notes and availability. Use **Hidden** to take an item off the menu temporarily. **Delete from catalog** archives its record so earlier orders can keep their item details. Apps Script stores the price in `Buy` with `BuyCurrencyID` set to `1`. Photos can be JPEG, PNG or WebP up to 15 MB. A square photo fills the menu card, and the browser scales uploads down to 1200 px on the longest side. Preview uploads stay in the current browser.

Use **Catalog → Categories** to add or rename a category. When deleting a category with items, choose where to move them. **Create custom item** saves a reusable item in the **Custom** category, with its price, photo and notes. The category is created with the first custom item. Customers see each custom item's name, photo and price as a made-to-order example with an **Ask for similar** link to Instagram. They can't order it online, and staff notes stay private. Hide the item to keep all of it private. A **One-off item** added to a sale is never shown to customers. Choose **Hide item for later** when creating it, or change its availability in the pencil editor. Hidden items stay under the **Hidden** filter until staff make them available. To change a pickup order, select **Replace** next to an existing line or search for an item to add. The result list shows the item name, category, ID and price.

The Apps Script photo function stores uploads in a private **Barrak Item Photos** folder in the script owner's Google Drive and saves the file reference in `ItemOnlinePicture` on the `Merged Items` sheet. The backend can still read previously saved image links. Removing a photo clears its link to the item. The uploaded file stays in Drive. Apps Script assigns the next numeric item ID and adds an `AdminRequestID` column on first use to prevent duplicate items on a retry. [Apps Script Drive service](https://developers.google.com/apps-script/reference/drive/drive-app)

Use the pencil beside a catalog price to change it. Apps Script writes the USD price to `Buy` for that item's ID. Orders retain the pricing saved with their items.

### Records and consistency

| Sheet | Records and keys |
| --- | --- |
| `Customers` | International phone number stored as text, first and last names, account activation time and a hidden column for the salted password hash. The first activation sets the name. Counter-sale points and redemptions require an activated account. |
| `Merged Items` and `Categories` | Existing catalog. Apps Script resolves selected items and quantities against it. |
| `Orders` | Stable request ID, status, item quantities, USD unit prices and applicable LBP rates saved in `Items`, order kind, phone and name at order time, estimated or earned points, redeemed points, and timestamps. Older orders may lack pricing. The first four legacy columns keep their positions. |
| `LoyaltyLedger` | Point credits and deductions with a unique event key, phone, amount, reason, and timestamp. The existing `OrderID` column holds the transaction ID for standalone redemptions. Posted entries determine the available balance. The redemption code on the receipt identifies the deduction. |
| `Wheel Setup` | One row: the current spin round (changed by **Reset spins**), when it started, `On` or `Off`, how many days prize codes stay valid, and the last save time. Created the first time staff save the wheel. |
| `Wheel Slices` | One row per slice in wheel order: slice ID, prize text, `Prize` or `No prize`, chance in percent, and stock (empty means no limit). Saving the wheel rewrites these rows. |
| `Wheel Spins` | One row per spin: spin ID (the customer's request ID, so a retried spin is not counted twice), time, spin round, phone, customer name, slice, prize, prize code, valid-until time, status (`Unused`, `Redeemed`, or `No prize`), and when the prize was given. Created on the first spin. |

The same Apps Script project uses a single script lock for order, points and account changes. The Sheet batch commits the order and linked points event together. Repeating the same completion or redemption request returns the saved result. Staff see active orders before completed orders, and the storefront refreshes balances and activity while open. Customer sessions use Apps Script cache. When a session expires, the customer can sign in again with their password. [Apps Script LockService](https://developers.google.com/apps-script/reference/lock/lock-service) · [Google Sheets batch updates](https://developers.google.com/workspace/sheets/api/guides/batch) · [Apps Script Cache](https://developers.google.com/apps-script/reference/cache/cache)

## Project layout

| Path | Purpose |
| --- | --- |
| `admin/index.html` | Dashboard layout and Bootstrap components |
| `assets/css/theme.css` | Reusable brand palette, fixed pixel typography classes, and component styles |
| `assets/css/admin.css` | Dashboard layout and responsive styles |
| `assets/css/shop.css` | Customer site layout and responsive styles |
| `assets/css/icons.css` | Site icons, generated by `scripts/build-icons.mjs` |
| `assets/js/admin.js` | Catalog, photos, and order interface |
| `assets/js/admin-visits.js` | Stamp card setup, counter QR, and customer stamp cards |
| `assets/js/admin-wheel.js` | Wheel setup, rounds, poster link and QR, prize lookup, and spin list |
| `assets/js/wheel.js` | Draws and animates the prize wheel on the customer site and in the dashboard preview |
| `assets/js/shop.js` | Customer sign-in, menu, order, points, stamp card, and My orders |
| `assets/js/select.js` | Site-styled dropdowns: every `<select>` keeps working underneath, the list always opens downward, and long lists get a search box |
| `assets/js/config.js` | Link to the Apps Script web app and the public site address |
| `assets/js/data.js` | Google Apps Script adapter and shared preview data |
| `assets/js/workflow.js` | Shared phone, order, loyalty, stamp card, and wheel rules |
| `apps-script/` | Sheets-backed server and manifest |
| `index.html` | Customer site |

## Storefront styling

**Type and icons.** Every page uses Montserrat from Google Fonts. Icons come from [Phosphor Icons](https://phosphoricons.com) (MIT license), bold weight, with filled versions for the stamps, the star and the map pin. They are SVG masks in `assets/css/icons.css`, painted in the text color, so they stay sharp at any size. Markup keeps short names such as `<i class="bi bi-bag">`. To add or change an icon, edit the list in `scripts/build-icons.mjs`. Then, in an empty folder outside the repo, run `npm pack @phosphor-icons/core` and unpack the archive with `tar -xzf`. Back in the repo, run `node scripts/build-icons.mjs <that folder>/package/assets`.

The storefront uses illustrative café photography generated with the built-in ImageGen tool. Each scene features items from the catalog. Staff manage individual product photos in the admin catalog.

### Espresso and basbousa

The sign-in page uses a plain brand-green background with the Barrak logo. The espresso and basbousa photo was used in an earlier design.

> Use case: photorealistic-natural. A single professional 3:2 landscape editorial food photograph for the sign-in page of Barrak, a Lebanese pastry and coffee shop. Show two actual menu items: a single espresso in a small white ceramic demitasse on a deep burgundy saucer, and a thick, warm golden square of Lebanese basbousa semolina cake with a single blanched almond on top on a small warm-white plate. The cups and plates should be physically plausible and precisely styled. On a light honey-toned wood café table near the window, with warm daylight and a softly blurred muted sage café wall. Place the espresso slightly behind and left of the basbousa. Use natural product scale and enough room on all sides for a centered website crop. Restrained, independent coffee shop editorial photography with natural cake texture and direct focus on the food. Keep the tabletop free of unnecessary props. No hands, printed text, lettering, logos, product packaging, montage, or graphic overlays.

### Knefe and espresso

The knefe and espresso photo was used in an earlier signed-in storefront design.

> Use case: photorealistic-natural. One landscape 3:2 editorial food photograph for Barrak's Lebanese café storefront, a close but tidy view of an actual menu item called knefe. On a plain off-white ceramic plate is one portion of Lebanese knefe, with golden fine semolina crust and a visible warm white cheese layer. A few finely chopped pistachios sit on the crust. A white espresso demitasse on a subdued sage saucer sits farther back to the right, softly out of focus. Warm honey-toned wood café table, natural side window light, subdued burgundy upholstery in the far background. Place the food near the center of the frame so a centered landscape crop keeps the plate and cup. Render realistic crumbs, simple dishware and soft shadows. Understated professional coffee shop editorial photography. No hands, extra desserts, bunches of garnish, printed text, logos, signage, montage, or graphic overlays.
