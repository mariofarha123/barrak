// Fast reads. All tables of a group come from the Sheets API in one request and stay in the script cache
// for a few minutes. Every write starts a new cache version, and work inside the write lock always reads
// the sheet itself, so a decision is never based on an old copy.
const TABLE_CACHE_SECONDS = 300;
const TABLE_CHUNK = 95000;
const TABLE_CHUNKS = 12;
let tables_ = {};
let settings_ = {};
let writing_ = false;
let openedBook_ = null;

function tableGroups_() {
  return {
    shop: {
      Customers: CUSTOMER_HEADERS.length + 1, Orders: ORDER_HEADERS.length, LoyaltyLedger: LEDGER_HEADERS.length,
      [PICKUP_ORDERING_SHEET]: PICKUP_ORDERING_HEADERS.length,
      'Visit Program': VISIT_PROGRAM_HEADERS.length + 1, 'Shop Visits': VISIT_HEADERS.length,
      'Wheel Setup': WHEEL_SETUP_HEADERS.length, 'Wheel Slices': WHEEL_SLICE_HEADERS.length, 'Wheel Spins': WHEEL_SPIN_HEADERS.length
    },
    catalog: { 'Merged Items': 0, Categories: 0, [EXCHANGE_RATE_SHEET]: 1 }
  };
}

// Each web request starts clean, even when Apps Script reuses a running instance.
function startRequest_() {
  tables_ = {};
  settings_ = {};
  writing_ = false;
  openedBook_ = null;
  const names = [DIRECT_SECRET, DIRECT_ADMIN, 'SPREADSHEET_ID'];
  const cached = CacheService.getScriptCache().getAll(names.map(name => `setting:${name}`));
  for (const name of names) if (cached[`setting:${name}`]) settings_[name] = cached[`setting:${name}`];
}

// Runs by itself when someone edits the Sheet by hand, so the website shows the change on its next refresh.
function onEdit() {
  CacheService.getScriptCache().removeAll(['tables:shop', 'tables:catalog']);
}

// Opening the spreadsheet is slow, so it only happens when an operation really needs a sheet object.
function openBook_() {
  const id = setting_('SPREADSHEET_ID');
  if (!id) throw new Error('Set the SPREADSHEET_ID property in Apps Script to connect the catalog.');
  const open = () => openedBook_ || (openedBook_ = SpreadsheetApp.openById(id.trim()));
  return {
    getId: () => id.trim(), getName: () => open().getName(),
    getSheetByName: name => open().getSheetByName(name), insertSheet: name => open().insertSheet(name)
  };
}

function tableGroup_(group) {
  if (tables_[group]) return tables_[group];
  const cache = CacheService.getScriptCache();
  // The catalog is only edited through sheet objects, so other writes can use its cached copy.
  const useCache = !writing_ || group === 'catalog';
  let version = '';
  if (useCache) {
    version = cache.get(`tables:${group}`);
    const stored = version && readTableCache_(cache, `${group}:${version}`);
    if (stored) return tables_[group] = stored;
    if (!version) {
      version = Utilities.getUuid();
      cache.put(`tables:${group}`, version, 21600);
    }
  }
  const tables = readTables_(group);
  if (useCache) writeTableCache_(cache, `${group}:${version}`, tables);
  return tables_[group] = tables;
}

function readTableCache_(cache, key) {
  try {
    const first = cache.get(`${key}:0`);
    if (!first) return null;
    const split = first.indexOf('|');
    const count = Number(first.slice(0, split));
    const parts = [first.slice(split + 1)];
    if (count > 1) {
      const keys = Array.from({ length: count - 1 }, (_, index) => `${key}:${index + 1}`);
      const rest = cache.getAll(keys);
      for (const name of keys) {
        if (!rest[name]) return null;
        parts.push(rest[name]);
      }
    }
    const packed = Utilities.newBlob(Utilities.base64Decode(parts.join('')), 'application/x-gzip');
    return JSON.parse(Utilities.ungzip(packed).getDataAsString('UTF-8'));
  } catch {
    return null;
  }
}

function writeTableCache_(cache, key, tables) {
  try {
    const blob = Utilities.newBlob('').setDataFromString(JSON.stringify(tables), 'UTF-8');
    const text = Utilities.base64Encode(Utilities.gzip(blob).getBytes());
    const count = Math.ceil(text.length / TABLE_CHUNK);
    if (count > TABLE_CHUNKS) return;
    const entries = {};
    for (let index = 0; index < count; index += 1) {
      entries[`${key}:${index}`] = `${index ? '' : `${count}|`}${text.slice(index * TABLE_CHUNK, (index + 1) * TABLE_CHUNK)}`;
    }
    cache.putAll(entries, TABLE_CACHE_SECONDS);
  } catch {
    // The website still works from the sheet when the cache is unavailable.
  }
}

function sheetIds_(refresh = false) {
  const cache = CacheService.getScriptCache();
  const cached = !refresh && cache.get('sheet-ids');
  if (cached) return JSON.parse(cached);
  const { sheets } = Sheets.Spreadsheets.get(openBook_().getId(), { fields: 'sheets.properties(sheetId,title)' });
  const ids = Object.fromEntries(sheets.map(({ properties }) => [properties.title, properties.sheetId ?? 0]));
  cache.put('sheet-ids', JSON.stringify(ids), 21600);
  return ids;
}

// Shop tables keep their formulas because timestamps carry the exact time in them; the catalog needs calculated prices.
function readTables_(group) {
  const widths = tableGroups_()[group];
  try {
    const ids = sheetIds_();
    const names = Object.keys(widths).filter(name => Object.prototype.hasOwnProperty.call(ids, name));
    if (group === 'catalog' && (!names.includes('Merged Items') || !names.includes('Categories'))) throw new Error('Sheet list changed.');
    const { valueRanges } = Sheets.Spreadsheets.Values.batchGet(openBook_().getId(), {
      ranges: names.map(name => widths[name] ? `'${name}'!A:${String.fromCharCode(64 + widths[name])}` : `'${name}'`),
      valueRenderOption: group === 'shop' ? 'FORMULA' : 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
    });
    return Object.fromEntries(names.map((name, index) => [name, valueRanges[index].values || []]));
  } catch {
    // The Sheets API has a per-minute limit and rejects renamed sheets. The spreadsheet service covers both.
    CacheService.getScriptCache().remove('sheet-ids');
    const book = openBook_();
    const tables = {};
    for (const name of Object.keys(widths)) {
      const sheet = book.getSheetByName(name);
      if (!sheet) continue;
      if (!sheet.getLastRow()) {
        tables[name] = [];
        continue;
      }
      const range = sheet.getRange(1, 1, sheet.getLastRow(), widths[name] ? Math.min(widths[name], sheet.getMaxColumns()) : sheet.getLastColumn());
      const formulas = group === 'shop' ? range.getFormulas() : null;
      tables[name] = range.getValues().map((row, line) => row.map((value, column) => formulas?.[line][column] ||
        (value instanceof Date ? value.toISOString() : value)));
    }
    return tables;
  }
}

// Rows below the heading, one per sheet line, so index + 2 is the line number.
function tableRows_(name, headers) {
  const table = tableGroup_('shop')[name];
  if (!table?.length) return [];
  checkHeaders_(name, headers, headers.map((_, index) => table[0][index] ?? ''));
  const times = timestampColumns_(headers);
  return table.slice(1).map(line => headers.map((_, index) => {
    const value = line[index] ?? '';
    return times.includes(index) ? timestampValue_(value) : value;
  }));
}

function timestampValue_(value) {
  if (typeof value === 'number') {
    // A date typed by hand is stored as local days since 30 December 1899.
    const local = new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 19);
    return Utilities.parseDate(local, TIMESTAMP_ZONE, "yyyy-MM-dd'T'HH:mm:ss").toISOString();
  }
  return /\+N\("(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)"\)$/i.exec(value)?.[1] || value;
}

function checkHeaders_(name, headers, names) {
  const legacyOrderHeader = name === 'Orders' && names.slice(4).every(value => value === '');
  const required = legacyOrderHeader ? headers.slice(0, 4) : headers;
  if (!required.every((header, index) => header === names[index])) {
    throw new Error(`Check the column headers in "${name}" before using the dashboard.`);
  }
}

// A table that is already set up only needs its ID for writing. Otherwise the sheet is created or completed first.
function writeTarget_(book, name, headers) {
  const heading = tableGroup_('shop')[name]?.[0];
  if (heading && headers.every((header, index) => header === heading[index])) {
    try {
      const id = sheetIds_()[name];
      if (id !== undefined) return { getSheetId: () => id };
    } catch {
      // Use the sheet itself when the Sheets API is over its limit.
    }
  }
  const sheet = commerceTable_(book, name, headers, true);
  CacheService.getScriptCache().remove('sheet-ids');
  return sheet;
}

function withLock_(operation) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return operation();
  } finally {
    lock.releaseLock();
  }
}

function withWriteLock_(operation) {
  return withLock_(() => {
    writing_ = true;
    tables_ = {};
    try {
      return operation();
    } finally {
      const cache = CacheService.getScriptCache();
      if (openedBook_) {
        SpreadsheetApp.flush();
        cache.put('tables:catalog', Utilities.getUuid(), 21600);
      }
      cache.put('tables:shop', Utilities.getUuid(), 21600);
      writing_ = false;
      tables_ = {};
    }
  });
}
