const ORDER_HEADERS = ['OrderID', 'SavedAt', 'Status', 'Items'];
const ITEM_HEADERS = ['ID', 'ItemName', 'CategoryID', 'CategoryName', 'ItemOnlinePicture'];
const ITEM_REQUEST_HEADER = 'AdminRequestID';
const RECENT_ORDER_LIMIT = 100;
const QUANTITY_LIMIT = 99;
const PHOTO_MAX_BYTES = 1536 * 1024;
const PHOTO_FOLDER_PROPERTY = 'ITEM_PHOTO_FOLDER_ID';
const PHOTO_EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function doGet(event) {
  const path = (event?.pathInfo || '').replace(/\/$/, '');
  if (path && path !== 'admin') return HtmlService.createHtmlOutput('Page not found.');

  return HtmlService.createHtmlOutputFromFile('Admin')
    .setTitle('Barrak Admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getDashboard() {
  const book = openBook_();
  return { ...readCatalog_(book), orders: recentOrders_(ordersSheet_(book)) };
}

function createItem(request) {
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

    const groups = readSheet_(namedSheet_(book, 'Categories'), ['ID', 'CategoryName']);
    const group = groups.rows.find(row => text_(row[groups.columns.ID]) === categoryId && text_(row[groups.columns.CategoryName]));
    const existingCategory = rows.find(row => (text_(row[columns.CategoryID]) || 'uncategorized') === categoryId && text_(row[columns.ID]));
    if (!group && !existingCategory) throw new Error('Choose an existing category from the catalog.');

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

    if (columns[ITEM_REQUEST_HEADER] === undefined) {
      const lastColumn = sheet.getLastColumn();
      if (lastColumn === sheet.getMaxColumns()) sheet.insertColumnAfter(lastColumn);
      sheet.getRange(1, lastColumn + 1).setValue(ITEM_REQUEST_HEADER);
      columns[ITEM_REQUEST_HEADER] = lastColumn;
    }

    const values = {
      ID: id,
      ItemName: name,
      ItemSecondName: name,
      CategoryID: group ? group[groups.columns.ID] : existingCategory[columns.CategoryID],
      CategoryName: group ? text_(group[groups.columns.CategoryName]) : text_(existingCategory[columns.CategoryName]) || 'Uncategorized',
      CategorySortNo: group?.[groups.columns.CategorySortNo] ?? '',
      ItemSortNo: highestSort + 1,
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

function saveItemImage(itemId, imageUrl) {
  const url = validateImageUrl_(imageUrl);
  return updateItemImage_(itemId, () => url);
}

function saveItemPhoto(itemId, requestId, upload) {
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

function saveOrder(request) {
  const id = recordId_(request?.id);
  if (!Array.isArray(request.lines) || !request.lines.length) throw new Error('Add an item before saving.');

  return withWriteLock_(() => {
    const book = openBook_();
    const existingSheet = ordersSheet_(book);
    const existingRow = orderRow_(existingSheet, id);
    if (existingRow) return readOrder_(existingSheet.getRange(existingRow, 1, 1, ORDER_HEADERS.length).getValues()[0]);

    const { items } = readCatalog_(book);
    const byId = new Map(items.map(item => [item.id, item]));
    const usedIds = new Set();
    const lines = request.lines.map(line => {
      const item = byId.get(text_(line?.itemId));
      if (!item) throw new Error('An item could not be found. Refresh the catalog and update the order.');
      if (usedIds.has(item.id)) throw new Error('An item appears more than once in the order.');
      if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > QUANTITY_LIMIT) {
        throw new Error(`Quantities must be between 1 and ${QUANTITY_LIMIT}.`);
      }
      usedIds.add(item.id);
      return { itemId: item.id, name: item.name, quantity: line.quantity };
    });
    const content = JSON.stringify(lines);
    if (content.length > 50000) throw new Error('This order is too large. Save it as separate orders.');

    const sheet = existingSheet || book.insertSheet('Orders');
    if (!sheet.getLastRow()) {
      sheet.getRange(1, 1, 1, ORDER_HEADERS.length).setValues([ORDER_HEADERS]);
      sheet.setFrozenRows(1);
    }
    const savedAt = new Date();
    const status = 'Open';
    sheet.appendRow([id, savedAt, status, content]);
    return { id, savedAt: savedAt.toISOString(), status, lines };
  });
}

function completeOrder(orderId) {
  return setOrderStatus_(orderId, 'Completed');
}

function cancelOrder(orderId) {
  return setOrderStatus_(orderId, 'Cancelled');
}

function deleteOrder(orderId) {
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const sheet = ordersSheet_(openBook_());
    const row = orderRow_(sheet, id);
    if (row) sheet.deleteRow(row);
    return recentOrders_(sheet);
  });
}

function setOrderStatus_(orderId, status) {
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const sheet = ordersSheet_(openBook_());
    const row = orderRow_(sheet, id);
    if (!row) throw new Error('This order could not be found.');
    const order = readOrder_(sheet.getRange(row, 1, 1, ORDER_HEADERS.length).getValues()[0]);
    if (order.status === status) return order;
    if (order.status !== 'Open') throw new Error(`This order is already ${order.status.toLowerCase()}.`);
    sheet.getRange(row, 3).setValue(status);
    return { ...order, status };
  });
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
    items.push({
      id, name, categoryId, categoryName: categories.get(categoryId).name,
      secondName: text_(row[catalog.columns.ItemSecondName]),
      imageUrl: validPhotoReference_(text_(row[catalog.columns.ItemOnlinePicture])),
      sort: sortValue_(row[catalog.columns.ItemSortNo])
    });
  }
  const categoryOrder = new Map(Array.from(categories.keys(), (id, index) => [id, index]));
  items.sort((a, b) => categoryOrder.get(a.categoryId) - categoryOrder.get(b.categoryId) || a.sort - b.sort);
  return { categories: Array.from(categories.values()), items: items.map(({ sort, ...item }) => item) };
}

function ordersSheet_(book) {
  const sheet = book.getSheetByName('Orders');
  if (sheet?.getLastRow()) {
    const [headers] = sheet.getRange(1, 1, 1, ORDER_HEADERS.length).getValues();
    if (!ORDER_HEADERS.every((header, index) => header === headers[index])) {
      throw new Error('The Orders sheet has unexpected headers. Check the setup guide.');
    }
  }
  return sheet;
}

function orderRow_(sheet, orderId) {
  if (!sheet || sheet.getLastRow() <= 1) return null;
  const cell = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(orderId).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : null;
}

function recentOrders_(sheet) {
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const count = Math.min(RECENT_ORDER_LIMIT, sheet.getLastRow() - 1);
  const start = sheet.getLastRow() - count + 1;
  return sheet.getRange(start, 1, count, ORDER_HEADERS.length).getValues()
    .filter(row => row[0]).reverse().map(readOrder_);
}

function readOrder_([id, savedAt, status, items]) {
  return { id: String(id), savedAt: new Date(savedAt).toISOString(), status, lines: JSON.parse(items) };
}

function recordId_(value) {
  const id = text_(value);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Invalid record ID.');
  return id;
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
