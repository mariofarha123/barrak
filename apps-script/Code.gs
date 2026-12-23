const ITEM_HEADERS = ['ID', 'ItemName', 'CategoryID', 'CategoryName', 'ItemOnlinePicture'];
const ITEM_REQUEST_HEADER = 'AdminRequestID';
const EXCHANGE_RATE_SHEET = 'Exchange Rate';
const EXCHANGE_RATE_HEADERS = ['LBP per USD'];
const PHOTO_MAX_BYTES = 1536 * 1024;
const PHOTO_FOLDER_PROPERTY = 'ITEM_PHOTO_FOLDER_ID';
const PHOTO_EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function doGet(event) {
  const path = (event?.pathInfo || '').replace(/\/$/, '');
  if (path === 'shop' && !PropertiesService.getScriptProperties().getProperty('BARRAK_GATEWAY_KEY')) {
    return HtmlService.createHtmlOutputFromFile('Shop').setTitle('Barrak Pastry & Coffee Shop')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  const result = path ? { ok: false, error: 'Page not found.' } : { ok: true, service: 'Barrak' };
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function getDashboard() {
  requireStaff_();
  const book = openBook_();
  return { ...readCatalog_(book), orders: BARRAK.staffQueue(readOrders_(book)), exchangeRate: readExchangeRate_(book) };
}

function readExchangeRate_(book) {
  const sheet = book.getSheetByName(EXCHANGE_RATE_SHEET);
  const rate = sheet?.getRange(2, 1, 1, 1).getValues()[0][0];
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

function saveExchangeRate(rate, expected) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const current = readExchangeRate_(book);
    BARRAK.validateExchangeRateChange(rate, current, expected);
    if (rate === current) return rate;

    const sheet = commerceTable_(book, EXCHANGE_RATE_SHEET, EXCHANGE_RATE_HEADERS, true);
    sheet.getRange(2, 1, 1, 1).setValues([[rate]]);
    return rate;
  });
}

function createItem(request) {
  requireStaff_();
  const requestId = recordId_(request?.requestId);
  const name = text_(request.name);
  const categoryId = text_(request.categoryId);
  const photo = photoUpload_(request.photo, requestId);
  if (!name || name.length > 120 || name.startsWith('=')) {
    throw new Error('Enter an item name of up to 120 characters that does not start with an equals sign.');
  }

  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Merged Items');
    const catalog = readSheet_(sheet, ITEM_HEADERS);
    const { rows, columns } = catalog;
    const previous = rows.find(row => row[columns[ITEM_REQUEST_HEADER]] === requestId);
    if (previous) return { ...readCatalog_(book, catalog), itemId: text_(previous[columns.ID]) };
    const price = BARRAK.catalogPrice(request.price);

    const groups = readSheet_(namedSheet_(book, 'Categories'), ['ID', 'CategoryName']);
    const group = groups.rows.find(row => text_(row[groups.columns.ID]) === categoryId && text_(row[groups.columns.CategoryName]));
    const existingCategory = rows.find(row => (text_(row[columns.CategoryID]) || 'uncategorized') === categoryId && text_(row[columns.ID]));
    if (!group && !existingCategory) throw new Error('Choose an existing category from the catalog.');
    const defaultRate = BARRAK.catalogRate(readCatalog_(book, catalog, groups).items);

    let highestId = 0;
    let highestSort = 0;
    for (const row of rows) {
      const id = Number(row[columns.ID]);
      if (Number.isSafeInteger(id)) highestId = Math.max(highestId, id);
      const sort = Number(row[columns.ItemSortNo]);
      if ((text_(row[columns.CategoryID]) || 'uncategorized') === categoryId && Number.isFinite(sort)) {
        highestSort = Math.max(highestSort, sort);
      }
    }
    const id = highestId + 1;
    if (!Number.isSafeInteger(id)) throw new Error('The next item ID is outside the supported range.');

    ensureItemColumns_(sheet, columns, ['Buy', 'BuyCurrencyID', 'BlackRate', ITEM_REQUEST_HEADER]);

    const values = {
      ID: id,
      ItemName: name,
      ItemSecondName: name,
      CategoryID: group ? group[groups.columns.ID] : existingCategory[columns.CategoryID],
      CategoryName: group ? text_(group[groups.columns.CategoryName]) : text_(existingCategory[columns.CategoryName]) || 'Uncategorized',
      CategorySortNo: group?.[groups.columns.CategorySortNo] ?? '',
      ItemSortNo: highestSort + 1,
      Buy: price,
      BuyCurrencyID: 1,
      BlackRate: defaultRate ?? '',
      ItemOnlinePicture: photo ? storePhoto_(photo) : validateImageUrl_(request.imageUrl),
      [ITEM_REQUEST_HEADER]: requestId
    };
    const row = Array(sheet.getLastColumn()).fill('');
    for (const [header, value] of Object.entries(values)) {
      if (columns[header] !== undefined) row[columns[header]] = value;
    }
    sheet.appendRow(row.map(sheetText_));
    return { ...readCatalog_(book, { columns, rows: [...rows, row] }, groups), itemId: String(id) };
  });
}

function ensureItemColumns_(sheet, columns, headers) {
  for (const header of headers) {
    if (columns[header] !== undefined) continue;
    const lastColumn = sheet.getLastColumn();
    if (lastColumn === sheet.getMaxColumns()) sheet.insertColumnAfter(lastColumn);
    sheet.getRange(1, lastColumn + 1).setValue(header);
    columns[header] = lastColumn;
  }
}

function saveItemPrice(itemId, value, expected) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Merged Items');
    const { rows, columns } = readSheet_(sheet, ITEM_HEADERS);
    const index = rows.findIndex(row => text_(row[columns.ID]) === text_(itemId) && text_(row[columns.ItemName]));
    if (index < 0) throw new Error('This item could not be found.');
    const row = rows[index];
    const previous = row[columns.Buy];
    const current = text_(row[columns.BuyCurrencyID]) === '1' && Number.isFinite(previous) && previous >= 0 ? previous : null;
    const price = BARRAK.editCatalogPrice(value, current, expected);
    if (price !== current) {
      ensureItemColumns_(sheet, columns, ['Buy', 'BuyCurrencyID']);
      applyCommerceWrites_(book, [setCells_(sheet, index + 2, columns.Buy, [price]),
        setCells_(sheet, index + 2, columns.BuyCurrencyID, [1])]);
    }
    const rate = row[columns.BlackRate];
    return { price, currency: 'USD', lbpPerUsd: Number.isFinite(rate) && rate > 0 ? rate : null };
  });
}

function saveItemImage(itemId, imageUrl) {
  requireStaff_();
  const url = validateImageUrl_(imageUrl);
  return updateItemImage_(itemId, () => url);
}

function saveItemPhoto(itemId, requestId, upload) {
  requireStaff_();
  const photo = photoUpload_(upload, recordId_(requestId));
  return updateItemImage_(itemId, () => photo ? storePhoto_(photo) : '');
}

function updateItemImage_(itemId, imageReference) {
  return withWriteLock_(() => {
    const sheet = namedSheet_(openBook_(), 'Merged Items');
    const { rows, columns } = readSheet_(sheet, ['ID', 'ItemOnlinePicture']);
    const index = rows.findIndex(row => text_(row[columns.ID]) === text_(itemId));
    if (index < 0) throw new Error('This item could not be found.');
    const reference = imageReference();
    sheet.getRange(index + 2, columns.ItemOnlinePicture + 1).setValue(reference);
    return reference;
  });
}

function getItemPhoto(reference) {
  requireStaff_();
  return readItemPhoto_(reference);
}

function getCustomerItemPhoto(token, reference) {
  sessionPhone_(token);
  if (!photoId_(reference)) throw new Error('Photo unavailable.');
  const sheet = namedSheet_(openBook_(), 'Merged Items');
  const { rows, columns } = readSheet_(sheet, ['ItemOnlinePicture']);
  if (!rows.some(row => text_(row[columns.ItemOnlinePicture]) === reference)) throw new Error('Photo unavailable.');
  return readItemPhoto_(reference);
}

function readItemPhoto_(reference) {
  const id = photoId_(reference);
  const folderId = PropertiesService.getScriptProperties().getProperty(PHOTO_FOLDER_PROPERTY);
  if (!id || !folderId) throw new Error('Photo unavailable.');
  const file = DriveApp.getFileById(id);
  const parents = file.getParents();
  let inFolder = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folderId) {
      inFolder = true;
      break;
    }
  }
  const type = file.getMimeType();
  if (!inFolder || file.isTrashed() || !Object.prototype.hasOwnProperty.call(PHOTO_EXTENSIONS, type) ||
      file.getSize() > PHOTO_MAX_BYTES) {
    throw new Error('Photo unavailable.');
  }
  return `data:${type};base64,${Utilities.base64Encode(file.getBlob().getBytes())}`;
}

function photoId_(reference) {
  return /^photo:([a-z\d_-]+)$/i.exec(text_(reference))?.[1];
}

function photoUpload_(upload, requestId) {
  if (upload == null) return null;
  const { type, data } = upload;
  if (!Object.prototype.hasOwnProperty.call(PHOTO_EXTENSIONS, type) ||
      typeof data !== 'string' || data.length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4) {
    throw new Error('Choose a supported photo within the upload limit.');
  }
  const bytes = Utilities.base64Decode(data);
  const matches = (signature, offset = 0) => signature.every((value, index) =>
    index + offset < bytes.length && (bytes[index + offset] & 255) === value);
  const validFormat = (
    (type === 'image/jpeg' && matches([255, 216, 255])) ||
    (type === 'image/png' && matches([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (type === 'image/webp' && matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8))
  );
  if (!validFormat || bytes.length > PHOTO_MAX_BYTES) throw new Error('Choose a valid JPEG, PNG, or WebP photo.');
  return Utilities.newBlob(bytes, type, `barrak-${requestId}.${PHOTO_EXTENSIONS[type]}`);
}

function storePhoto_(photo) {
  const properties = PropertiesService.getScriptProperties();
  const folderId = properties.getProperty(PHOTO_FOLDER_PROPERTY);
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.createFolder('Barrak Item Photos');
  if (!folderId) properties.setProperty(PHOTO_FOLDER_PROPERTY, folder.getId());

  // The same upload request can safely retry after a lost response or a sheet write failure.
  const matching = folder.getFilesByName(photo.getName());
  const file = matching.hasNext() ? matching.next() : folder.createFile(photo);
  return `photo:${file.getId()}`;
}

function requireStaff_() {
  if (typeof gatewayStaff_ !== 'undefined' && gatewayStaff_) return;
  const email = text_(Session.getActiveUser().getEmail()).toLowerCase();
  const staff = text_(PropertiesService.getScriptProperties().getProperty('STAFF_EMAILS'))
    .toLowerCase().split(',').map(entry => entry.trim());
  if (!email || !staff.includes(email)) throw new Error('Sign in to Google with an approved Barrak staff account.');
}

function openBook_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Set the SPREADSHEET_ID property in Apps Script to connect the catalog.');
  return SpreadsheetApp.openById(id.trim());
}

function namedSheet_(book, name) {
  const sheet = book.getSheetByName(name);
  if (!sheet) throw new Error(`The "${name}" sheet could not be found.`);
  return sheet;
}

function readSheet_(sheet, required) {
  const [heading, ...rows] = sheet.getDataRange().getValues();
  const columns = Object.fromEntries(heading.map((header, index) => [text_(header), index]));
  const missing = required.filter(header => !Object.prototype.hasOwnProperty.call(columns, header));
  if (missing.length) throw new Error(`Missing columns in "${sheet.getName()}": ${missing.join(', ')}.`);
  return { rows, columns };
}

function readCatalog_(
  book,
  catalog = readSheet_(namedSheet_(book, 'Merged Items'), ITEM_HEADERS),
  groups = readSheet_(namedSheet_(book, 'Categories'), ['ID', 'CategoryName'])
) {

  const populated = (row, id, name) => text_(row[id]) && text_(row[name]);
  const orderedCategories = groups.rows
    .filter(row => populated(row, groups.columns.ID, groups.columns.CategoryName))
    .map(row => ({
      id: text_(row[groups.columns.ID]),
      name: text_(row[groups.columns.CategoryName]),
      sort: sortValue_(row[groups.columns.CategorySortNo])
    }))
    .sort((a, b) => a.sort - b.sort);
  const categories = new Map(orderedCategories.map(({ id, name }) => [id, { id, name }]));
  const seen = new Set();
  const items = [];
  for (const row of catalog.rows) {
    const id = text_(row[catalog.columns.ID]);
    const name = text_(row[catalog.columns.ItemName]);
    if (!id && !name) continue;
    if (!id || !name || seen.has(id)) throw new Error(`Merged Items requires a unique ID and name for each item. Check "${name || id}".`);
    seen.add(id);
    const categoryId = text_(row[catalog.columns.CategoryID]) || 'uncategorized';
    if (!categories.has(categoryId)) {
      categories.set(categoryId, { id: categoryId, name: text_(row[catalog.columns.CategoryName]) || 'Uncategorized' });
    }
    const price = row[catalog.columns.Buy];
    const currency = text_(row[catalog.columns.BuyCurrencyID]) === '1' ? 'USD' : '';
    const sellingPrice = Number.isFinite(price) && price >= 0 && currency ? { price, currency } : {};
    const lbpPerUsd = row[catalog.columns.BlackRate];
    if (sellingPrice.currency === 'USD' && Number.isFinite(lbpPerUsd) && lbpPerUsd > 0) {
      sellingPrice.lbpPerUsd = lbpPerUsd;
    }
    items.push({
      id, name, categoryId, categoryName: categories.get(categoryId).name,
      secondName: text_(row[catalog.columns.ItemSecondName]),
      imageUrl: validPhotoReference_(text_(row[catalog.columns.ItemOnlinePicture])),
      ...sellingPrice,
      sort: sortValue_(row[catalog.columns.ItemSortNo])
    });
  }
  const categoryOrder = new Map(Array.from(categories.keys(), (id, index) => [id, index]));
  items.sort((a, b) => categoryOrder.get(a.categoryId) - categoryOrder.get(b.categoryId) || a.sort - b.sort);
  return { categories: Array.from(categories.values()), items: items.map(({ sort, ...item }) => item) };
}

function recordId_(value) {
  return BARRAK.requireRecordId(value);
}

function withWriteLock_(operation) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const result = operation();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function text_(value) {
  return value === undefined || value === null ? '' : String(value).trim();
}

function sheetText_(value) {
  return typeof value === 'string' && value.startsWith('=') ? `'${value}` : value;
}

function sortValue_(value) {
  return text_(value) && Number.isFinite(Number(value)) ? Number(value) : Number.MAX_SAFE_INTEGER;
}

function validImageUrl_(url) {
  return url.length <= 2000 && /^https:\/\/[a-z\d.-]+(?::\d+)?(?:[/?#][^\s]*)?$/i.test(url) ? url : '';
}

function validPhotoReference_(reference) {
  return photoId_(reference) ? reference : validImageUrl_(reference);
}

function validateImageUrl_(value) {
  const url = text_(value);
  if (!url) return '';
  if (!validImageUrl_(url)) throw new Error('Enter a direct HTTPS image link.');
  return url;
}
