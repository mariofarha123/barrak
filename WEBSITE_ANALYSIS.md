# Barrak website analysis

Reviewed on 23 December 2026 against the current working files.

The main customer and cashier flows work in the local preview. The most important changes before launch concern pricing consistency, saved sale records, and products without prices. The visual system and mobile layouts are in good shape, but the menu needs product photography and clearer public business information.

## Scope and verification

Reviewed both HTML pages, all browser JavaScript, the shared styles, catalog data, Node server and gateway, Apps Script backend, build script, and deployment documentation. Existing application files were left unchanged; this report is the only project file added by this review.

Checks performed:

- Headless Chrome browser checks using isolated browser storage, without changing an existing customer or cashier browser profile.
- Customer sign-in, search/menu loading, adding items, cart totals, and pickup submission.
- Pickup progression through Preparing, Ready, and Completed; crediting points only after completion.
- Repeated order requests, repeated points redemptions, insufficient-balance rejection, and preserving credited points when deleting a completed order.
- One stamp per Beirut calendar day, gift redemption, one wheel spin per customer, prize redemption, exhausted prize stock, and expired-code rejection.
- Cashier custom-item entry and sale totals; rejection of customer custom items and quantities above 99.
- Stale pickup edits and stale exchange-rate writes rejected by the shared rules.
- Customer and cashier layouts at 320, 390, 768, 1024, and 1440 pixels. No horizontal page overflow in the states checked.
- Ten automated axe accessibility scans across sign-in, storefront, cart, wheel dialog, and staff sections. No violations under the selected WCAG A/AA checks. This does not establish complete accessibility conformance.
- Parsing of every browser JavaScript and Apps Script file, Node script syntax checks, and a successful Apps Script build in a temporary project copy.
- Gateway authentication, logout, origin checks, and login throttling using a mocked upstream. Actual SMS delivery, production cookies/HTTPS, Google permissions, live spreadsheet data, service quotas, and concurrent production traffic were not verified.

## Architecture

The customer site is `index.html`; the staff interface is `admin/index.html`. Both use shared rules in `workflow.js`, data adapters in `data.js`, and reusable catalog, phone, dropdown, and wheel components.

The local server is currently running the browser preview: data comes from `data/catalog.json`, changes are stored in browser localStorage/IndexedDB, and customer sign-in does not send an SMS. In configured live mode, the Node gateway authenticates staff, manages HTTP-only cookies, and forwards permitted methods to Apps Script. Apps Script accesses private Google Sheets and Drive and uses Twilio Verify for customer sign-in.

Orders and points are committed together with the Sheets batch API under a script lock. This is a useful consistency safeguard. Several financial operations also use stable request IDs, and order edits/exchange-rate changes check for stale versions.

## Findings to fix first

### 1. High: exchange-rate changes leave order totals stale

Confirmed in both the customer cart and cashier draft. Add one Basbousa at USD 5.55 with a rate of 90,000. Change the rate to 100,000: the product card updates to LBP 555,000, while the current order still shows LBP 499,500. A quantity change redraws the order and corrects it.

The customer activity refresh updates product cards without calling `renderCart()`. The cashier rate-save and rate-refresh paths update the catalog without calling `renderDraft()`.

Evidence: `assets/js/shop.js:644`, `assets/js/admin.js:745`, `assets/js/admin.js:1154`.

Recommendation: recalculate all visible price summaries whenever the rate changes, including current orders and custom-item equivalents.

### 2. High: saved catalog lines do not retain transaction prices

A submitted catalog line is saved as `{ itemId, quantity, name }`. It omits the unit price and currency; the order also omits its total and the exchange rate used. Custom items retain their USD price, so the two line types have different record completeness.

Consequently, historical catalog sales cannot establish the amount quoted at submission. Reading the current catalog later cannot recover the original price after a price change.

Evidence: `assets/js/workflow.js:92`, `apps-script/Commerce.gs:186`.

Recommendation: resolve prices on the server and save a transaction snapshot containing unit prices, currency, calculated totals, and the applicable conversion rate. Display those saved amounts in order details/history.

### 3. High: newly created products can be ordered without a price

The Add item form captures name, category, and photo but no selling price. The created product has no price or currency. The server's order validation still accepts it.

Confirmed by creating an item in isolated preview storage and successfully submitting a customer order for it. In the customer cart, one unpriced item makes the complete total disappear. In the cashier view, unpriced quantities are excluded from the displayed total, while Complete sale remains available.

Evidence: `admin/index.html:480`, `assets/js/data.js:333`, `apps-script/Code.gs:88`, `assets/js/shop.js:705`, `assets/js/admin.js:353`.

Recommendation: collect and save a price when creating an item, or keep the item unavailable for ordering until its price is configured. Enforce that rule on the server.

## Reliability and operational findings

### 4. Medium: the live catalog becomes stale in open tabs

The eight-second customer poll fetches orders, rewards, and the exchange rate, but not catalog changes. Cashier polling also omits catalog changes. New products, edited names, changed prices, and photo updates therefore do not consistently appear in other open live tabs until a full reload. Preview storage events refresh more data, so preview behavior can hide this difference.

Evidence: `apps-script/Commerce.gs:25`, `assets/js/shop.js:644`, `assets/js/admin.js:1154`.

Recommendation: return a catalog revision and refresh the catalog when it changes, reconciling current carts/drafts at the same time.

### 5. Medium: older records are inaccessible through parts of the interface

The staff queue includes all active orders but only the latest 100 inactive orders. There is no server paging for older staff history. Older guest counter sales are especially affected because they cannot be recovered through a customer's phone lookup to add points later. Standalone redemptions returned to a customer are also capped at the latest 20, regardless of the browser's Show older orders button.

Evidence: `assets/js/workflow.js:65`, `apps-script/Commerce.gs:230`.

Recommendation: provide server-side history pagination/search and a direct order-reference lookup.

### 6. Medium: backend work grows with the entire transaction history

Customer polling reads all order rows before filtering for one phone, reads the ledger, and reads visit/wheel history. Many read paths acquire the same global script lock used for writes. Individual private product-photo requests also read the catalog and access Drive.

This is a scaling risk rather than a measured production failure. More history and simultaneous customers increase service calls, lock contention, and response time even when nothing has changed.

Evidence: `apps-script/Commerce.gs:224`, `apps-script/Commerce.gs:291`, `apps-script/Code.gs:137`, `apps-script/Code.gs:282`.

Recommendation: cache suitable catalog/photo data, introduce revisions and paging, reduce repeated full-sheet scans, and measure representative concurrent load while retaining atomic transaction writes.

### 7. Medium: one malformed order row can break unrelated views

`readOrders_()` parses every order's JSON and converts its dates without isolating invalid rows. A single malformed Items cell or date can therefore fail the dashboard and customer activity for other customers.

Evidence: `apps-script/Commerce.gs:291`.

Recommendation: validate rows independently and surface a specific staff diagnostic for damaged records.

### 8. Medium: session and throttle state is local to one Node process

Staff sessions use an in-memory Map. Restarting the process signs staff out, and multiple instances need shared session state or a deliberate routing strategy. Login throttling is global: after 12 incorrect requests, a correct staff login also receives HTTP 429 until the window resets; this behavior was confirmed locally. SMS limits are likewise shared across all customers on that process.

Evidence: `scripts/website-api.mjs:31`, `scripts/website-api.mjs:85`, `scripts/website-api.mjs:117`.

Recommendation: choose a deployment/session strategy explicitly and scope throttling so it protects the service while preserving access for unrelated users.

### 9. Medium: customer logout hides server failures

Customer logout clears local state and starts the server request without awaiting it; errors are swallowed. If the request fails, the server session and HTTP-only cookie may remain valid, allowing a later reload to restore sign-in despite the interface having shown a signed-out screen.

Evidence: `assets/js/data.js:126`.

Recommendation: await server logout and communicate an unsuccessful sign-out so the user can retry.

### 10. Medium: shared staff access has no individual accountability

Live website staff use one shared access code. Order changes, points deductions, gifts, and wheel changes do not record an individual staff identity. Some program settings also lack the stale-write checks already present for pickup edits and exchange rates, so one cashier can overwrite another cashier's recent settings.

Evidence: `scripts/website-api.mjs`, `apps-script/Commerce.gs:1`, `apps-script/Visits.gs:37`, `apps-script/Wheel.gs:84`.

Recommendation: add individual staff identities and actor fields if operational accountability is required; add revision checks to shared program settings.

### 11. Low: USD and LBP use different rounding bases

55 of the 228 bundled prices contain more than two decimal places. USD totals round each unit to cents, while LBP calculations use the original fractional value. For example, Sa7en Knefe has a stored USD price of 3.8888888889: it displays USD 3.89 and LBP 350,000 at 90,000, while converting the displayed USD amount gives LBP 350,100.

Evidence: `data/catalog.json`, `assets/js/shop.js:705`, `assets/js/admin.js:353`.

Recommendation: define whether USD or LBP is the authoritative price, then apply and explain one consistent rounding policy.

## Design, content, and customer experience

- **Brand and layout:** the burgundy, sage, cream palette and display/body fonts form a consistent identity. Cards, buttons, dialogs, and staff navigation are coherent. The mobile tab bar and current-order sheet worked in the checked flows.
- **Photography:** all 228 bundled products have empty photo references. Large square placeholders dominate the menu, particularly on phones. Add photos for the most important products first; consider a more compact presentation for products awaiting photos. Live Sheets may contain photos that are absent from the bundled snapshot.
- **First visit:** customers must provide first name, last name, and phone, and in live mode complete SMS verification, before seeing the menu. A public browsing path would help customers judge the selection and prices before creating an account.
- **Business information:** the storefront provides a map and Instagram link after sign-in, but no visible opening hours, callable phone number, pickup timing estimate, or public contact section. These are useful for deciding whether and when to order.
- **Order acceptance:** no opening-hours, sold-out, or pause-orders control is present. All catalog items with valid IDs remain orderable. Add those controls if staff cannot always fulfill the full catalog immediately.
- **Privacy information:** no visible privacy notice explains the stored names, phone numbers, order history, and rewards records. Document what is stored and how customers can request changes or removal.
- **Catalog wording:** review public category/item names such as `Chame3`, `Paques`, `Gateaux New`, and `Deliverry`. Some may be intentional internal names, but customer-facing labels should be deliberate. One bundled item, Cham3a, has a zero price; confirm whether that is intentional.
- **Rewards communication:** points, stamps, and the wheel are separate systems. Their interfaces work, but clear gift descriptions and concise wheel rules will help customers understand what each earns. Equal-sized wheel slices do not represent the configured probabilities.
- **Visit verification:** the stamp program verifies the static check-in link and daily limit. It does not establish physical presence. If on-site presence is essential, use an additional counter validation mechanism.

## Accessibility, performance, and discoverability

Accessible labels, live status messages, quantity-control names, focus management, skip links, reduced-motion handling, and responsive layouts are positive features. Automated checks were clean in the tested states. Manual screen-reader testing, iPhone keyboard/zoom behavior, and Safari/Firefox checks remain worthwhile; only Chrome was exercised here.

The provided Node server sends `Cache-Control: no-store` for static assets and implements no compression. This adds repeat loading cost unless a production proxy handles it. Use asset versioning and cache headers for static resources while keeping account/API responses private. Private photo requests currently return base64 data rather than cacheable image responses.

Bootstrap, icons, phone validation, fonts, and QR libraries depend on external CDNs. Some scripts have integrity attributes, while Bootstrap does not. Bootstrap or phone-library loading failures can prevent key interactions. Consider self-hosting critical dependencies and add a usable failure state. This review did not check current dependency advisories.

The customer page has a title and description, but no canonical URL, social sharing metadata, or business structured data. The login-gated menu is difficult to use as public search content. The staff page has no noindex directive. Prioritize a public business/menu page before adding more search metadata.

## Maintainability and deployment

Shared workflow rules are a strong foundation, and the code generally renders user data with textContent rather than HTML strings. Photo uploads validate type/size and are resized in the browser. The server keeps gateway credentials out of browser markup.

The project has no committed automated test suite, package scripts, or CI configuration. `admin.js` is approximately 1,550 lines and `shop.js` approximately 900, with substantial mutable UI state. Preserve the shared rules and gradually split order, customer, and pricing responsibilities as features grow. The confirmed pricing-refresh bugs are useful candidates for regression coverage.

The generated Apps Script storefront built successfully, but its HTML was approximately 1 MB because scripts/styles and repeated logo references are embedded. The Node-hosted pages use normal external assets. Treat the build result and website server as distinct deployment paths.

With all live environment variables absent, the website intentionally starts in browser preview mode. A production smoke check should explicitly confirm Google Sheets mode, actual customer verification, staff authentication, and cross-device data sharing. The included server does not add HTTPS or production security headers; confirm those at the deployment proxy. No backup, retention, monitoring, or deployment automation is committed here, so verify those operational arrangements separately.

## Recommended order of work

1. Fix exchange-rate redraws in customer and cashier orders.
2. Store server-resolved transaction prices/totals and prevent unpriced purchases.
3. Refresh catalogs by revision and add complete order-history access.
4. Add public business/menu information, product photos, and order-availability controls.
5. Validate live SMS/Sheets deployment, concurrent load, logout behavior, sessions, and staff accountability.
6. Add focused regression tests, static caching, and remaining accessibility/browser checks.
