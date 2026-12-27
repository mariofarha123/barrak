// Run these two from the Apps Script editor to start fresh after testing. The website cannot call them.
// The menu, categories, exchange rate, stamp card settings, shop QR code and wheel settings stay as they are.
const TEST_DATA_CHECK = 'BARRAK_CLEAR_CHECK';
const TEST_DATA_MINUTES = 15;

function testDataSheets_() {
  return { Customers: CUSTOMER_HEADERS, Orders: ORDER_HEADERS, LoyaltyLedger: LEDGER_HEADERS,
    'Shop Visits': VISIT_HEADERS, 'Wheel Spins': WHEEL_SPIN_HEADERS };
}

function testDataCounts_() {
  return Object.entries(testDataSheets_()).map(([name, headers]) => `${name}: ${tableRows_(name, headers).filter(row => row[0]).length}`).join(', ');
}

// Step 1: shows what step 2 would remove. It changes nothing in the Sheet.
function previewTestData() {
  onEdit();
  const people = tableRows_('Customers', CUSTOMER_HEADERS).filter(row => row[0]);
  console.log(`These rows would be removed. ${testDataCounts_()}`);
  for (const row of people) console.log(`Customer: ${text_(row[1])} ${text_(row[2])} (number ending ${text_(row[0]).slice(-3)})`);
  for (const order of readOrders_(openBook_())) {
    console.log(`Order ${order.savedAt.slice(0, 10)}, ${order.status}, ${order.customerName || 'Guest'}: ${order.lines.map(line => `${line.quantity} x ${line.name}`).join(', ')}`);
  }
  const { rows, columns } = readSheet_(namedSheet_(openBook_(), 'Merged Items'), ITEM_HEADERS);
  const added = rows.filter(row => row[columns[ITEM_REQUEST_HEADER]] && catalogStatus_(row, columns) !== 'Deleted');
  if (added.length) {
    console.log(`Menu items added from the admin stay. Delete any test ones in the admin: ${added.map(row => text_(row[columns.ItemName])).join(', ')}`);
  }
  PropertiesService.getScriptProperties().setProperty(TEST_DATA_CHECK, `${Date.now()}|${testDataCounts_()}`);
  console.log(`If all of this is test data, run clearTestData within ${TEST_DATA_MINUTES} minutes.`);
}

// Step 2: copies the whole Sheet to Google Drive, then removes every customer, order, point, stamp and spin.
function clearTestData() {
  const properties = PropertiesService.getScriptProperties();
  const [time, seen] = String(properties.getProperty(TEST_DATA_CHECK) || '').split('|');
  if (!seen || Date.now() - Number(time) > TEST_DATA_MINUTES * 60000) throw new Error('Run previewTestData first and check the list.');
  withWriteLock_(() => {
    if (testDataCounts_() !== seen) throw new Error('The data changed since the preview. Run previewTestData again.');
    const book = openBook_();
    const sheets = Object.keys(testDataSheets_()).map(name => book.getSheetByName(name)).filter(sheet => sheet && sheet.getLastRow() > 1);
    const day = Utilities.formatDate(new Date(), TIMESTAMP_ZONE, 'yyyy-MM-dd HH.mm');
    const backup = SpreadsheetApp.openById(book.getId()).copy(`Barrak backup before clearing test data ${day}`);
    console.log(`Backup saved in Google Drive: ${backup.getUrl()}`);
    for (const sheet of sheets) sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).clearContent();
  });
  properties.deleteProperty(TEST_DATA_CHECK);
  console.log(`Done. Remaining rows: ${testDataCounts_()}`);
}
