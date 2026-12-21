# Barrak

A plain HTML, CSS, and JavaScript storefront and staff dashboard for the Barrak pastry and coffee shop. Bootstrap powers the responsive layout and components. The preview includes the 228 items and 16 categories from `Merged_Items_and_Categories.xlsx`.

## Local preview

```powershell
node scripts/serve.mjs
```

Open <http://127.0.0.1:3000/> for the customer site and <http://127.0.0.1:3000/admin/> for the staff dashboard. Open both in the same browser profile. The preview reads `data/catalog.json` and shares catalog changes, orders, points, and redemptions across both tabs. Bootstrap, Bootstrap Icons, and the theme fonts load from their CDNs.

The preview stores orders and points in one browser profile, with sign-in by phone number. Lebanese local numbers and their international equivalents identify the same account. Existing preview orders without a phone stay unassigned. [Lebanon numbering plan](https://www.ituob.org/issues/1213-en/)

## Order and loyalty flow

| Situation | What staff and the customer do |
| --- | --- |
| Phone order | The customer signs in with their phone and places a pickup order. **Orders** shows it as **New** with the customer's name, phone, and items. Staff choose **Start preparing**, then **Mark ready**. The customer can follow progress in **Activity**. Staff choose **Mark collected** after handing over the paid order. |
| Counter sale | The cashier adds the items in **Catalog**, asks for the customer's phone, and chooses **Check**. The cashier verifies the number and chooses **Complete sale** after payment. A new number can earn points before the customer first signs in. Leave the phone blank for a guest sale. |
| Reward | The customer gives their phone number at the counter. In **Customers**, the cashier looks up the number, selects the item and enters the points agreed with the customer. The cashier reviews the redemption and selects **Hand over and redeem** when they provide the item. The customer sees the deduction and item in **Activity**. |

Barrak currently awards 10 points per item on collection or on completion of a linked counter sale. The rate lives in `assets/js/workflow.js` and is included in the Apps Script bundle. Cancelling a pending pickup clears its estimated points. Deleting a finished order removes it from the order list and preserves the completed points entry. Older preview reward claims can still be collected or cancelled by staff.

## Deploy the Google Sheets backend

1. Open the original workbook in Drive and choose **File → Save as Google Sheets**. Keep the `Merged Items` and `Categories` names and headers. Keep the workbook private. [Google’s workbook conversion instructions](https://support.google.com/docs/answer/9331167)
2. Run `node scripts/build-apps-script.mjs`. In the converted workbook, open **Extensions → Apps Script**. Add `Code.gs`, `Commerce.gs`, `CustomerAuth.gs`, and `Workflow.gs` from `dist/apps-script/`. Create the **Shop** HTML file from the generated bundle. Enable the manifest in project settings and replace it with the generated `appsscript.json`. The manifest adds the advanced Sheets service. Enable the Sheets API for the Cloud project if you use a standard Cloud project. [Apps Script advanced services](https://developers.google.com/apps-script/guides/services/advanced)
3. Set the script properties below under **Project Settings → Script Properties**. Configure Twilio Verify with a six-digit SMS code and enable delivery to the countries you serve. Store the Verify credentials in Apps Script properties. Test delivery to a real Lebanese phone before rollout. [Twilio Verify SMS](https://www.twilio.com/docs/verify/sms) · [Twilio Verify geographic permissions](https://www.twilio.com/docs/verify/verify-geo-permissions)
4. Serve `admin/index.html` at `/admin/` on the Barrak website. The website dashboard currently uses browser preview data. A production website deployment needs an authenticated connection to the Apps Script staff functions before using this dashboard for live orders or loyalty. The server checks the signed-in Google identity against `STAFF_EMAILS` on every staff operation. [Apps Script Session](https://developers.google.com/apps-script/reference/base/session)
5. Once Twilio Verify and the live website dashboard connection are configured, the customer web app can be deployed as **Me**, available to **Anyone** where your Workspace permits it, with `/shop` after `/exec`. The customer verifies their phone by SMS before the backend returns their activity or accepts orders. [Apps Script Web Apps](https://developers.google.com/apps-script/guides/web)

| Script property | Value |
| --- | --- |
| `SPREADSHEET_ID` | The ID between `/d/` and `/edit` in the converted workbook URL |
| `STAFF_EMAILS` | Comma-separated Google account emails for approved staff |
| `TWILIO_API_KEY` | API key SID used for Twilio Verify |
| `TWILIO_API_SECRET` | The API key secret |
| `TWILIO_VERIFY_SERVICE_SID` | The Verify service SID |

In **Catalog → Add item**, enter a name and category and optionally choose a photo from your device. Click an existing item's photo to upload a replacement or remove the current photo. Files can be JPEG, PNG, or WebP and up to 15 MB. The browser resizes catalog photos for the dashboard. Preview uploads are saved in the current browser.

The Apps Script photo function stores uploads in a private **Barrak Item Photos** folder in the script owner's Google Drive and saves the file reference in `ItemOnlinePicture` on the `Merged Items` sheet. The backend can still read previously saved image links. Removing a photo clears its link to the item. The uploaded file stays in Drive. Apps Script assigns the next numeric item ID and adds an `AdminRequestID` column on first use to prevent duplicate items on a retry. [Apps Script Drive service](https://developers.google.com/apps-script/reference/drive/drive-app)

### Records and consistency

| Sheet | Records and keys |
| --- | --- |
| `Customers` | Normalized international phone number stored as text, first and last names, and the most recent SMS verification time. Counter sales can create a phone-only record that is filled in at verified sign-in. |
| `Merged Items` and `Categories` | Existing catalog. Apps Script resolves selected items and quantities against it. |
| `Orders` | Stable request ID, status, a snapshot of the items and quantities, order kind, phone and name at order time, estimated or earned points, redeemed points, and timestamps. The first four legacy columns keep their positions. |
| `LoyaltyLedger` | Point credits and deductions with a unique event key, order ID, phone, amount, reason, and timestamp. Posted entries determine the available balance. |

The same Apps Script project uses a single script lock for order and point changes. The Sheet batch commits the order and linked points event together. Repeating the same completion or redemption request returns the saved result. Staff see active orders before completed orders, and the storefront refreshes balances and activity while open. SMS sessions use Apps Script cache and may require a fresh sign-in when a session expires. [Apps Script LockService](https://developers.google.com/apps-script/reference/lock/lock-service) · [Google Sheets batch updates](https://developers.google.com/workspace/sheets/api/guides/batch) · [Apps Script Cache](https://developers.google.com/apps-script/reference/cache/cache)

## Project layout

| Path | Purpose |
| --- | --- |
| `admin/index.html` | Dashboard layout and Bootstrap components |
| `assets/css/theme.css` | Reusable brand palette, fixed pixel typography classes, and component styles |
| `assets/css/admin.css` | Dashboard layout and responsive styles |
| `assets/css/shop.css` | Customer site layout and responsive styles |
| `assets/js/admin.js` | Catalog, photos, and order interface |
| `assets/js/shop.js` | Customer menu, cart, points, and reward activity |
| `assets/js/data.js` | Google Apps Script adapter and shared preview data |
| `assets/js/workflow.js` | Shared phone, order, and loyalty rules |
| `apps-script/` | Sheets-backed server and manifest |
| `index.html` | Customer site |

## Storefront styling

The storefront uses illustrative café photography generated with the built-in ImageGen tool. Each scene features items from the catalog. Staff manage individual product photos in the admin catalog.

### Espresso and basbousa

`assets/images/barrak-espresso-basbousa.jpg` is the sign-in photograph.

> Use case: photorealistic-natural. A single professional 3:2 landscape editorial food photograph for the sign-in page of Barrak, a Lebanese pastry and coffee shop. Show two actual menu items: a single espresso in a small white ceramic demitasse on a deep burgundy saucer, and a thick, warm golden square of Lebanese basbousa semolina cake with a single blanched almond on top on a small warm-white plate. The cups and plates should be physically plausible and precisely styled. On a light honey-toned wood café table near the window, with warm daylight and a softly blurred muted sage café wall. Place the espresso slightly behind and left of the basbousa. Use natural product scale and enough room on all sides for a centered website crop. Restrained, independent coffee shop editorial photography with natural cake texture and direct focus on the food. Keep the tabletop free of unnecessary props. No hands, printed text, lettering, logos, product packaging, montage, or graphic overlays.

### Knefe and espresso

`assets/images/barrak-knefe-espresso.jpg` is the signed-in storefront photograph.

> Use case: photorealistic-natural. One landscape 3:2 editorial food photograph for Barrak's Lebanese café storefront, a close but tidy view of an actual menu item called knefe. On a plain off-white ceramic plate is one portion of Lebanese knefe, with golden fine semolina crust and a visible warm white cheese layer. A few finely chopped pistachios sit on the crust. A white espresso demitasse on a subdued sage saucer sits farther back to the right, softly out of focus. Warm honey-toned wood café table, natural side window light, subdued burgundy upholstery in the far background. Place the food near the center of the frame so a centered landscape crop keeps the plate and cup. Render realistic crumbs, simple dishware and soft shadows. Understated professional coffee shop editorial photography. No hands, extra desserts, bunches of garnish, printed text, logos, signage, montage, or graphic overlays.
