const ITEM_HEADERS = ['ID', 'ItemName', 'CategoryID', 'CategoryName', 'ItemOnlinePicture'];
const ITEM_REQUEST_HEADER = 'AdminRequestID';
const ITEM_STATUS_HEADER = 'CatalogStatus';
const CATEGORY_HEADERS = ['ID', 'CategoryName'];
const STAFF_ONLY_HEADER = 'StaffOnly';
const ITEM_NOTES_HEADER = 'StaffNotes';
const EXCHANGE_RATE_SHEET = 'Exchange Rate';
const EXCHANGE_RATE_HEADERS = ['LBP per USD'];
const PHOTO_MAX_BYTES = 1536 * 1024;
const PHOTO_FOLDER_PROPERTY = 'ITEM_PHOTO_FOLDER_ID';
const PHOTO_EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function doGet(event) {
  const path = (event?.pathInfo || '').replace(/\/$/, '');
  const result = path ? { ok: false, error: 'Page not found.' } : { ok: true, service: 'Barrak' };
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function getDashboard() {
  requireStaff_();
  const book = openBook_();
  return { ...readCatalog_(book, { includeHidden: true }), orders: BARRAK.staffQueue(readOrders_(book)),
    exchangeRate: readExchangeRate_(book), pickupOrdering: pickupOrdering_() };
}

function readExchangeRate_(book) {
  const rate = openedBook_ && writing_ ? book.getSheetByName(EXCHANGE_RATE_SHEET)?.getRange(2, 1, 1, 1).getValues()[0][0]
    : tableGroup_('catalog')[EXCHANGE_RATE_SHEET]?.[1]?.[0];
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
  const name = BARRAK.catalogName(request.name);
  const categoryId = text_(request.categoryId);
  const photo = photoUpload_(request.photo, requestId);

  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Merged Items');
    const catalog = readSheet_(sheet, ITEM_HEADERS);
    const { rows, columns } = catalog;
    const previous = rows.find(row => row[columns[ITEM_REQUEST_HEADER]] === requestId);
    if (previous) {
      if (catalogStatus_(previous, columns) === 'Deleted') throw new Error('This item was deleted. Open Add item to start again.');
      return { ...readCatalog_(book, { catalog, includeHidden: true }), itemId: text_(previous[columns.ID]) };
    }
    const price = BARRAK.catalogPrice(request.price);
    const hidden = BARRAK.catalogHidden(request.hidden);

    const groups = readSheet_(namedSheet_(book, 'Categories'), CATEGORY_HEADERS);
    const group = categoryRow_(groups, categoryId);
    const existingCategory = !groups.rows.some(row => text_(row[groups.columns.ID]) === categoryId) &&
      rows.find(row => (text_(row[columns.CategoryID]) || 'uncategorized') === categoryId && text_(row[columns.ID]));
    if (!group && !existingCategory) throw new Error('Choose an existing category from the catalog.');
    const defaultRate = BARRAK.catalogRate(readCatalog_(book, { catalog, groups }).items);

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

    const notes = BARRAK.catalogNotes(request.notes);
    ensureItemColumns_(sheet, columns, ['Buy', 'BuyCurrencyID', 'BlackRate', ITEM_REQUEST_HEADER, ITEM_STATUS_HEADER, ITEM_NOTES_HEADER]);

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
      [ITEM_STATUS_HEADER]: hidden ? 'Hidden' : 'Available',
      [ITEM_NOTES_HEADER]: notes,
      [ITEM_REQUEST_HEADER]: requestId
    };
    const row = Array(sheet.getLastColumn()).fill('');
    for (const [header, value] of Object.entries(values)) {
      if (columns[header] !== undefined) row[columns[header]] = value;
    }
    sheet.appendRow(row.map(sheetText_));
    return { ...readCatalog_(book, { catalog: { columns, rows: [...rows, row] }, groups, includeHidden: true }), itemId: String(id) };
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

function catalogStatus_(row, columns) {
  const state = text_(row[columns[ITEM_STATUS_HEADER]]).toLowerCase();
  if (state === 'deleted') return 'Deleted';
  return !state || state === 'available' ? 'Available' : 'Hidden';
}

function saveCatalogItem(itemId, request) {
  requireStaff_();
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Invalid item changes.');
  const photoChanged = Object.prototype.hasOwnProperty.call(request, 'photo');
  const photo = photoChanged ? photoUpload_(request.photo, recordId_(request.photoRequestId)) : null;
  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Merged Items');
    const { rows, columns } = readSheet_(sheet, ITEM_HEADERS);
    const index = rows.findIndex(row => text_(row[columns.ID]) === text_(itemId) && text_(row[columns.ItemName]));
    const row = rows[index];
    if (!row || catalogStatus_(row, columns) === 'Deleted') throw new Error('This item could not be found.');
    const item = {
      name: text_(row[columns.ItemName]), secondName: text_(row[columns.ItemSecondName]),
      hidden: catalogStatus_(row, columns) === 'Hidden', price: row[columns.Buy],
      currency: text_(row[columns.BuyCurrencyID]) === '1' ? 'USD' : '',
      categoryId: text_(row[columns.CategoryID]) || 'uncategorized', notes: text_(row[columns[ITEM_NOTES_HEADER]])
    };
    const changes = BARRAK.catalogChanges(request, item);
    const values = {};
    if ('name' in changes) values.ItemName = changes.name;
    if ('secondName' in changes && columns.ItemSecondName !== undefined) values.ItemSecondName = changes.secondName;
    if ('price' in changes) Object.assign(values, { Buy: changes.price, BuyCurrencyID: 1 });
    if ('hidden' in changes) values[ITEM_STATUS_HEADER] = changes.hidden ? 'Hidden' : 'Available';
    if ('notes' in changes) values[ITEM_NOTES_HEADER] = changes.notes;
    if ('categoryId' in changes) {
      const groups = readSheet_(namedSheet_(book, 'Categories'), CATEGORY_HEADERS);
      const group = categoryRow_(groups, changes.categoryId);
      if (!group) throw new Error('Choose an available category.');
      changes.categoryName = text_(group[groups.columns.CategoryName]);
      Object.assign(values, {
        CategoryID: group[groups.columns.ID], CategoryName: changes.categoryName,
        CategorySortNo: group[groups.columns.CategorySortNo] ?? ''
      });
    }
    if (photoChanged) {
      changes.imageUrl = photo ? storePhoto_(photo) : '';
      values.ItemOnlinePicture = changes.imageUrl;
    }
    const entries = Object.entries(values);
    ensureItemColumns_(sheet, columns, Object.keys(values));
    if (entries.length) {
      applyCommerceWrites_(book, entries.map(([header, value]) => setCells_(sheet, index + 2, columns[header], [value])));
    }
    const rate = row[columns.BlackRate];
    return { ...changes, ...(changes.currency ? { lbpPerUsd: Number.isFinite(rate) && rate > 0 ? rate : null } : {}) };
  });
}

function categoryRow_(groups, id) {
  const { rows, columns } = groups;
  return rows.find(row => text_(row[columns.ID]) === id && text_(row[columns.CategoryName]) && catalogStatus_(row, columns) !== 'Deleted');
}

function staffCategory_(value, name) {
  return !BARRAK.customCategory(name) && (value === true || /^true$/i.test(text_(value)));
}

function saveCatalogCategory(request) {
  requireStaff_();
  const name = BARRAK.catalogName(request?.name);
  if (typeof request.staffOnly !== 'boolean') throw new Error('Choose who can see the category.');
  const id = text_(request.id);
  const requestId = id ? '' : recordId_(request.requestId);
  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Categories');
    const groups = readSheet_(sheet, CATEGORY_HEADERS);
    const { rows, columns } = groups;
    const row = id ? categoryRow_(groups, id) : rows.find(entry => entry[columns[ITEM_REQUEST_HEADER]] === requestId);
    if ((id && !row) || (row && catalogStatus_(row, columns) === 'Deleted')) throw new Error('This category could not be found.');
    if (row && !id) return readCatalog_(book, { includeHidden: true });
    if (rows.some(entry => entry !== row && catalogStatus_(entry, columns) !== 'Deleted' &&
      text_(entry[columns.CategoryName]).toLowerCase() === name.toLowerCase())) {
      throw new Error('A category with this name already exists.');
    }
    ensureItemColumns_(sheet, columns, ['CategorySortNo', STAFF_ONLY_HEADER, ITEM_STATUS_HEADER, ITEM_REQUEST_HEADER]);
    if (!row) {
      const next = Math.max(0, ...rows.map(entry => Number(entry[columns.ID]) || 0)) + 1;
      const sort = Math.max(0, ...rows.map(entry => Number(entry[columns.CategorySortNo]) || 0)) + 1;
      const values = Array(sheet.getLastColumn()).fill('');
      values[columns.ID] = next;
      values[columns.CategoryName] = name;
      values[columns.CategorySortNo] = sort;
      values[columns[STAFF_ONLY_HEADER]] = String(request.staffOnly);
      values[columns[ITEM_STATUS_HEADER]] = 'Available';
      values[columns[ITEM_REQUEST_HEADER]] = requestId;
      applyCommerceWrites_(book, [appendCells_(sheet, values)]);
    } else {
      const line = rows.indexOf(row) + 2;
      const currentName = text_(row[columns.CategoryName]);
      const currentStaffOnly = staffCategory_(row[columns[STAFF_ONLY_HEADER]], currentName);
      if ((request.expectedName !== currentName && name !== currentName) ||
          (request.expectedStaffOnly !== currentStaffOnly && request.staffOnly !== currentStaffOnly)) {
        throw new Error('This category changed. Reopen it before trying again.');
      }
      const writes = [setCells_(sheet, line, columns.CategoryName, [name]),
        setCells_(sheet, line, columns[STAFF_ONLY_HEADER], [String(request.staffOnly)])];
      if (name !== currentName) {
        const items = namedSheet_(book, 'Merged Items');
        const catalog = readSheet_(items, ITEM_HEADERS);
        catalog.rows.forEach((item, index) => {
          if (text_(item[catalog.columns.CategoryID]) === id && catalogStatus_(item, catalog.columns) !== 'Deleted') {
            writes.push(setCells_(items, index + 2, catalog.columns.CategoryName, [name]));
          }
        });
      }
      applyCommerceWrites_(book, writes);
    }
    return readCatalog_(book, { includeHidden: true });
  });
}

function deleteCatalogCategory(categoryId, replacementId) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Categories');
    const groups = readSheet_(sheet, CATEGORY_HEADERS);
    const id = text_(categoryId);
    const index = groups.rows.findIndex(row => text_(row[groups.columns.ID]) === id && text_(row[groups.columns.CategoryName]));
    if (index < 0) throw new Error('This category could not be found.');
    const category = groups.rows[index];
    if (catalogStatus_(category, groups.columns) === 'Deleted') return readCatalog_(book, { includeHidden: true });
    const items = namedSheet_(book, 'Merged Items');
    const { rows, columns } = readSheet_(items, ITEM_HEADERS);
    const assigned = rows.flatMap((row, index) =>
      text_(row[columns.CategoryID]) === id && catalogStatus_(row, columns) !== 'Deleted' ? [index + 2] : []);
    const replacement = text_(replacementId) !== id && categoryRow_(groups, text_(replacementId));
    if (assigned.length && !replacement) throw new Error('Choose a category to move the items to before deleting.');
    ensureItemColumns_(sheet, groups.columns, [ITEM_STATUS_HEADER]);
    const moved = [setCells_(sheet, index + 2, groups.columns[ITEM_STATUS_HEADER], ['Deleted'])];
    if (assigned.length) {
      const hide = staffCategory_(category[groups.columns[STAFF_ONLY_HEADER]], category[groups.columns.CategoryName]) &&
        !staffCategory_(replacement[groups.columns[STAFF_ONLY_HEADER]], replacement[groups.columns.CategoryName]);
      ensureItemColumns_(items, columns, ['CategorySortNo', ...(hide ? [ITEM_STATUS_HEADER] : [])]);
      for (const row of assigned) {
        moved.push(setCells_(items, row, columns.CategoryID, [replacement[groups.columns.ID]]),
          setCells_(items, row, columns.CategoryName, [replacement[groups.columns.CategoryName]]),
          setCells_(items, row, columns.CategorySortNo, [replacement[groups.columns.CategorySortNo] ?? '']));
        if (hide) moved.push(setCells_(items, row, columns[ITEM_STATUS_HEADER], ['Hidden']));
      }
    }
    applyCommerceWrites_(book, moved);
    return readCatalog_(book, { includeHidden: true });
  });
}

function deleteCatalogItem(itemId) {
  requireStaff_();
  return withWriteLock_(() => {
    const sheet = namedSheet_(openBook_(), 'Merged Items');
    const { rows, columns } = readSheet_(sheet, ITEM_HEADERS);
    const index = rows.findIndex(row => text_(row[columns.ID]) === text_(itemId) && text_(row[columns.ItemName]));
    if (index < 0) throw new Error('This item could not be found.');
    if (catalogStatus_(rows[index], columns) !== 'Deleted') {
      ensureItemColumns_(sheet, columns, [ITEM_STATUS_HEADER]);
      sheet.getRange(index + 2, columns[ITEM_STATUS_HEADER] + 1).setValue('Deleted');
    }
    return { id: text_(itemId), deleted: true };
  });
}

function saveItemPrice(itemId, value, expected) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const sheet = namedSheet_(book, 'Merged Items');
    const { rows, columns } = readSheet_(sheet, ITEM_HEADERS);
    const index = rows.findIndex(row => text_(row[columns.ID]) === text_(itemId) && text_(row[columns.ItemName]));
    if (index < 0 || catalogStatus_(rows[index], columns) === 'Deleted') throw new Error('This item could not be found.');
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
    if (index < 0 || catalogStatus_(rows[index], columns) === 'Deleted') throw new Error('This item could not be found.');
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
  if (!readCatalog_(openBook_()).items.some(item => item.imageUrl === reference)) {
    throw new Error('Photo unavailable.');
  }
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

function namedSheet_(book, name) {
  const sheet = book.getSheetByName(name);
  if (!sheet) throw new Error(`The "${name}" sheet could not be found.`);
  return sheet;
}

// While staff edit the catalog, the sheet itself is read again so the result includes the change.
function catalogTable_(book, name, required) {
  if (openedBook_ && writing_) return readSheet_(namedSheet_(book, name), required);
  const table = tableGroup_('catalog')[name];
  if (!table?.length) throw new Error(`The "${name}" sheet could not be found.`);
  return sheetTable_(table.map(row => table[0].map((_, index) => row[index] ?? '')), name, required);
}

function readSheet_(sheet, required) {
  return sheetTable_(sheet.getDataRange().getValues(), sheet.getName(), required);
}

function sheetTable_([heading, ...rows], name, required) {
  const columns = Object.fromEntries(heading.map((header, index) => [text_(header), index]));
  const missing = required.filter(header => !Object.prototype.hasOwnProperty.call(columns, header));
  if (missing.length) throw new Error(`Missing columns in "${name}": ${missing.join(', ')}.`);
  return { rows, columns };
}

function readCatalog_(book, {
  catalog = catalogTable_(book, 'Merged Items', ITEM_HEADERS),
  groups = catalogTable_(book, 'Categories', CATEGORY_HEADERS),
  includeHidden = false
} = {}) {

  const populated = (row, id, name) => text_(row[id]) && text_(row[name]);
  const deletedCategories = new Set(groups.rows.filter(row => catalogStatus_(row, groups.columns) === 'Deleted')
    .map(row => text_(row[groups.columns.ID])));
  const orderedCategories = groups.rows
    .filter(row => populated(row, groups.columns.ID, groups.columns.CategoryName) && !deletedCategories.has(text_(row[groups.columns.ID])))
    .map(row => ({
      id: text_(row[groups.columns.ID]),
      name: text_(row[groups.columns.CategoryName]),
      staffOnly: staffCategory_(row[groups.columns[STAFF_ONLY_HEADER]], row[groups.columns.CategoryName]),
      sort: sortValue_(row[groups.columns.CategorySortNo])
    }))
    .sort((a, b) => a.sort - b.sort);
  const categories = new Map(orderedCategories.map(({ sort, ...category }) => [category.id, category]));
  const seen = new Set();
  const items = [];
  for (const row of catalog.rows) {
    const id = text_(row[catalog.columns.ID]);
    const name = text_(row[catalog.columns.ItemName]);
    if (!id && !name) continue;
    if (!id || !name || seen.has(id)) throw new Error(`Merged Items requires a unique ID and name for each item. Check "${name || id}".`);
    seen.add(id);
    const status = catalogStatus_(row, catalog.columns);
    if (status === 'Deleted' || (status === 'Hidden' && !includeHidden)) continue;
    const categoryId = text_(row[catalog.columns.CategoryID]) || 'uncategorized';
    if (deletedCategories.has(categoryId) || (!includeHidden && categories.get(categoryId)?.staffOnly)) continue;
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
      id, name, categoryId, categoryName: categories.get(categoryId).name, hidden: status === 'Hidden',
      secondName: text_(row[catalog.columns.ItemSecondName]),
      imageUrl: validPhotoReference_(text_(row[catalog.columns.ItemOnlinePicture])),
      ...(includeHidden ? { notes: text_(row[catalog.columns[ITEM_NOTES_HEADER]]) }
        : BARRAK.customCategory(categories.get(categoryId).name) ? { madeToOrder: true } : {}),
      ...sellingPrice,
      sort: sortValue_(row[catalog.columns.ItemSortNo])
    });
  }
  const categoryOrder = new Map(Array.from(categories.keys(), (id, index) => [id, index]));
  items.sort((a, b) => categoryOrder.get(a.categoryId) - categoryOrder.get(b.categoryId) || a.sort - b.sort);
  return { categories: Array.from(categories.values()).filter(category => includeHidden || !category.staffOnly),
    items: items.map(({ sort, ...item }) => item) };
}

function recordId_(value) {
  return BARRAK.requireRecordId(value);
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
