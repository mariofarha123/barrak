const ORDER_HEADERS = ['OrderID', 'SavedAt', 'Status', 'Items', 'Kind', 'Phone', 'CustomerName', 'PointsEarned', 'PointsSpent', 'UpdatedAt'];
const CUSTOMER_HEADERS = ['Phone', 'FirstName', 'LastName', 'VerifiedAt'];
const LEDGER_HEADERS = ['EventID', 'Phone', 'OrderID', 'PointsDelta', 'Reason', 'RecordedAt'];
const REDEMPTION_REASON = 'redemption';
const TIMESTAMP_HEADERS = ['SavedAt', 'UpdatedAt', 'VerifiedAt', 'RecordedAt', 'RoundStartedAt', 'SpunAt', 'ValidUntil', 'RedeemedAt'];
const TIMESTAMP_FORMAT = 'mmm d, yyyy h:mm am/pm';
const TIMESTAMP_ZONE = 'Asia/Beirut';

function getStaffOrders(includeExchangeRate) {
  requireStaff_();
  const book = openBook_();
  const orders = BARRAK.staffQueue(readOrders_(book));
  return includeExchangeRate === true ? { orders, exchangeRate: readExchangeRate_(book) } : orders;
}

function getCustomerDashboard(token) {
  const phone = sessionPhone_(token);
  const book = openBook_();
  const { categories, items } = readCatalog_(book);
  return {
    categories,
    items,
    exchangeRate: readExchangeRate_(book),
    ...withWriteLock_(() => customerActivity_(book, phone))
  };
}

function getCustomerActivity(token) {
  const phone = sessionPhone_(token);
  const book = openBook_();
  return { ...withWriteLock_(() => customerActivity_(book, phone)), exchangeRate: readExchangeRate_(book) };
}

function lookupCustomer(value) {
  requireStaff_();
  const phone = BARRAK.requirePhone(value);
  return withWriteLock_(() => {
    const book = openBook_();
    const account = customerAccount_(book, phone);
    return { phone, profile: account?.profile || null, ...customerActivity_(book, phone, true) };
  });
}

function placeCustomerOrder(token, request) {
  return writeOrder_(request, 'customer', sessionPhone_(token), 'Open');
}

function completeCounterSale(request) {
  requireStaff_();
  const phone = request?.phone ? BARRAK.requirePhone(request.phone) : '';
  return writeOrder_(request, 'counter', phone, 'Completed');
}

function creditCounterSale(orderId, value) {
  requireStaff_();
  const id = recordId_(orderId);
  const phone = BARRAK.requirePhone(value);
  return withWriteLock_(() => {
    const book = openBook_();
    const order = readOrders_(book).find(entry => entry.id === id);
    const linked = BARRAK.linkCounterSale(order, phone);
    if (linked === order) return order;
    if (ledgerRows_(book).some(row => row[0] === `credit:${id}`)) {
      throw new Error('This sale already has points credited to a phone number.');
    }
    const account = customerAccount_(book, phone);
    if (!account) throw new Error(BARRAK.noAccountMessage);
    linked.customerName = accountName_(account);
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    applyCommerceWrites_(book, [
      setCells_(sheet, order.row, 5, [phone, linked.customerName, linked.pointsEarned]),
      setCells_(sheet, order.row, 9, [new Date(linked.updatedAt)]),
      pointEntry_(book, linked, linked.pointsEarned, 'credit')
    ]);
    return linked;
  });
}

function redeemPoints(request) {
  requireStaff_();
  const id = recordId_(request?.id);
  const phone = BARRAK.requirePhone(request?.phone);
  const points = BARRAK.requirePointsAmount(request?.points);
  return withWriteLock_(() => {
    const book = openBook_();
    const ledger = ledgerRows_(book);
    const balance = pointBalance_(ledger.filter(row => row[1] === phone));
    const events = ledger.filter(row => row[2] === id);
    const existing = events.find(row => row[0] === `${REDEMPTION_REASON}:${id}` || row[0] === `redeem:${id}`);
    if (existing) {
      const receipt = redemptionRecord_(existing);
      if (receipt.customerPhone !== phone || receipt.pointsSpent !== points) {
        throw new Error('This request has already been used.');
      }
      if (events.some(row => row[0] === `refund:${id}`)) throw new Error('This redemption was already refunded.');
      return { ...receipt, pointsRemaining: balance };
    }
    const orders = commerceTable_(book, 'Orders', ORDER_HEADERS, false);
    if (events.length || commerceRows_(orders, ORDER_HEADERS).some(row => text_(row[0]) === id)) {
      throw new Error('This request has already been used.');
    }
    if (!customerAccount_(book, phone)) throw new Error(BARRAK.noAccountMessage);
    if (points > balance) throw new Error('The customer does not have enough available points.');

    const receipt = { id, customerPhone: phone, pointsSpent: points, savedAt: new Date().toISOString() };
    applyCommerceWrites_(book, [pointEntry_(book, receipt, -points, REDEMPTION_REASON, receipt.savedAt)]);
    return { ...receipt, pointsRemaining: balance - points };
  });
}

function saveOrder(request) {
  requireStaff_();
  return writeOrder_(request, 'counter', BARRAK.requirePhone(request?.phone), 'Open');
}

function completeOrder(orderId) {
  return updateOrderStatus(orderId, 'Completed');
}

function cancelOrder(orderId) {
  return updateOrderStatus(orderId, 'Cancelled');
}

function editPickupOrder(orderId, request) {
  requireStaff_();
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const book = openBook_();
    const order = readOrders_(book).find(entry => entry.id === id);
    const edited = BARRAK.revisePickupOrder(order, readCatalog_(book, { includeHidden: true }).items, request, readExchangeRate_(book));
    if (edited === order) return order;
    const contents = orderContents_(edited.lines);
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    applyCommerceWrites_(book, [
      setCells_(sheet, order.row, 2, [edited.status, contents]),
      setCells_(sheet, order.row, 7, [edited.pointsEarned]),
      setCells_(sheet, order.row, 9, [new Date(edited.updatedAt)])
    ]);
    return edited;
  });
}

function updateOrderStatus(orderId, status, expectedRevision) {
  requireStaff_();
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const book = openBook_();
    const order = readOrders_(book).find(entry => entry.id === id);
    if (!order) throw new Error('This order could not be found.');
    if (order.status === status) return order;
    if (expectedRevision !== undefined) BARRAK.checkOrderRevision(order, expectedRevision);
    if (!BARRAK.orderActive(order) || (status !== 'Cancelled' && status !== BARRAK.nextStatus(order))) {
      throw new Error('This order changed. Refresh the order before updating it.');
    }
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    const updated = { ...order, status, updatedAt: BARRAK.nextOrderUpdate(order) };
    const writes = [
      setCells_(sheet, order.row, 2, [status]),
      setCells_(sheet, order.row, 9, [new Date(updated.updatedAt)])
    ];
    if (status === 'Completed' && order.customerPhone && order.pointsEarned > 0) {
      writes.push(pointEntry_(book, updated, order.pointsEarned, 'credit'));
    }
    if (status === 'Cancelled') addRefund_(book, order, writes);
    applyCommerceWrites_(book, writes);
    return updated;
  });
}

function deleteOrder(orderId) {
  requireStaff_();
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const book = openBook_();
    const orders = readOrders_(book);
    const order = orders.find(entry => entry.id === id);
    if (!order) return BARRAK.staffQueue(orders);
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    const writes = [
      { deleteDimension: { range: { sheetId: sheet.getSheetId(), dimension: 'ROWS', startIndex: order.row - 1, endIndex: order.row } } },
      pointEntry_(book, order, 0, 'delete')
    ];
    addRefund_(book, order, writes);
    applyCommerceWrites_(book, writes);
    return BARRAK.staffQueue(orders.filter(entry => entry.id !== id));
  });
}

function writeOrder_(request, kind, phone, status) {
  const id = recordId_(request?.id);
  return withWriteLock_(() => {
    const book = openBook_();
    const existing = readOrders_(book).find(order => order.id === id);
    if (existing) {
      const anonymousCounterRetry = kind === 'counter' && !phone;
      if (existing.kind !== kind || (!anonymousCounterRetry && existing.customerPhone !== phone)) {
        throw new Error('This request has already been used.');
      }
      return existing;
    }
    if (ledgerRows_(book).some(row => row[2] === id)) throw new Error('This order has already been processed.');
    const customer = phone ? customerAccount_(book, phone) : null;
    if (kind === 'customer' && !customer) throw new Error('Your session expired. Sign in again.');
    if (phone && !customer) throw new Error(BARRAK.noAccountMessage);

    const { items } = readCatalog_(book, { includeHidden: kind === 'counter' });
    const lines = BARRAK.orderLines(items, request.lines, { custom: kind === 'counter', exchangeRate: readExchangeRate_(book) });
    if (kind === 'counter') {
      const photos = lines.map((line, index) => line.custom
        ? photoUpload_(request.lines[index].photo, `sale-${id}-${line.itemId}`) : null);
      photos.forEach((photo, index) => {
        if (photo) lines[index].photoRef = storePhoto_(photo);
      });
    }
    const contents = orderContents_(lines);
    const pointsEarned = phone ? BARRAK.earnedPoints(lines) : 0;
    const customerName = customer ? accountName_(customer) : '';
    const savedAt = new Date().toISOString();
    const order = { id, savedAt, status, lines, kind, customerPhone: phone, customerName, pointsEarned, pointsSpent: 0, updatedAt: savedAt };
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    const time = new Date(savedAt);
    const writes = [appendCells_(sheet, [id, time, status, contents, kind, phone, customerName, pointsEarned, 0, time])];
    if (status === 'Completed' && pointsEarned) writes.push(pointEntry_(book, order, pointsEarned, 'credit'));
    applyCommerceWrites_(book, writes);
    return order;
  });
}

function orderContents_(lines) {
  const contents = JSON.stringify(lines);
  if (contents.length > 50000) throw new Error('Split this order into smaller orders.');
  return contents;
}

function customerActivity_(book, phone, staff = false) {
  const orders = readOrders_(book).filter(order => order.customerPhone === phone);
  const pending = orders.filter(BARRAK.orderActive).reduce((total, order) => total + order.pointsEarned, 0);
  return { ...loyaltySnapshot_(book, phone), pending, orders: staff ? orders : orders.map(BARRAK.customerOrder),
    visits: customerVisits_(book, phone), wheel: customerWheel_(book, phone) };
}

function loyaltySnapshot_(book, phone) {
  const ledger = ledgerRows_(book).filter(row => row[1] === phone);
  const redemptions = ledger.filter(row => row[4] === REDEMPTION_REASON).slice(-20).reverse().map(redemptionRecord_);
  return { balance: pointBalance_(ledger), redemptions };
}

function redemptionRecord_(row) {
  const time = new Date(row[5]);
  const savedAt = Number.isNaN(time.getTime()) ? '' : time.toISOString();
  return { id: text_(row[2]), customerPhone: text_(row[1]), pointsSpent: -Number(row[3]), savedAt };
}

function addRefund_(book, order, writes) {
  if (order.kind !== 'reward' || !BARRAK.orderActive(order) || !order.pointsSpent) return;
  if (ledgerRows_(book).some(row => row[0] === `redeem:${order.id}`)) {
    writes.push(pointEntry_(book, order, order.pointsSpent, 'refund'));
  }
}

function pointEntry_(book, order, delta, reason, recordedAt = new Date().toISOString()) {
  const ledger = commerceTable_(book, 'LoyaltyLedger', LEDGER_HEADERS, true);
  return appendCells_(ledger, [`${reason}:${order.id}`, order.customerPhone, order.id, delta, reason, new Date(recordedAt)]);
}

function pointBalance_(ledger) {
  let balance = 0;
  for (const row of ledger) {
    const points = Number(row[3]);
    if (!Number.isSafeInteger(points) || !Number.isSafeInteger(balance + points)) {
      throw new Error('The points ledger has an invalid entry.');
    }
    balance += points;
  }
  return balance;
}

function ledgerRows_(book) {
  const sheet = commerceTable_(book, 'LoyaltyLedger', LEDGER_HEADERS, false);
  return commerceRows_(sheet, LEDGER_HEADERS);
}

function findCustomer_(book, phone) {
  const sheet = commerceTable_(book, 'Customers', CUSTOMER_HEADERS, false);
  const rows = commerceRows_(sheet, CUSTOMER_HEADERS);
  const verifiedIndex = rows.findIndex(row => row[3] && row[0] && BARRAK.normalizePhone(row[0]) === phone);
  const index = verifiedIndex >= 0 ? verifiedIndex : rows.findIndex(row => row[0] && BARRAK.normalizePhone(row[0]) === phone);
  if (index < 0) return null;
  const [, firstName, lastName, verified] = rows[index];
  return { row: index + 2, profile: { phone, firstName: text_(firstName), lastName: text_(lastName), verified: Boolean(verified) } };
}

// A customer account is a phone number that finished SMS sign-in on the website.
// Older counter sales could leave a phone-only row without a sign-in; it is not an account.
function customerAccount_(book, phone) {
  const customer = findCustomer_(book, phone);
  return customer?.profile.verified ? customer : null;
}

function accountName_(account) {
  return `${account.profile.firstName} ${account.profile.lastName}`.trim();
}

function readOrders_(book) {
  const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, false);
  return commerceRows_(sheet, ORDER_HEADERS).map((values, index) => {
    const [id, savedAt, status, items, kind, phone, name, earned, spent, updatedAt] = values;
    if (!id) return null;
    return {
      id: text_(id), savedAt: new Date(savedAt).toISOString(), status, lines: JSON.parse(items),
      kind: kind || 'counter', customerPhone: text_(phone), customerName: text_(name),
      pointsEarned: Number(earned) || 0, pointsSpent: Number(spent) || 0,
      updatedAt: new Date(updatedAt || savedAt).toISOString(), row: index + 2
    };
  }).filter(Boolean).reverse();
}

function commerceRows_(sheet, headers) {
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const range = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(headers.length, sheet.getMaxColumns()));
  const rows = range.getValues();
  const columns = timestampColumns_(headers);
  if (!rows.some(row => columns.some(column => row[column] instanceof Date || typeof row[column] === 'number'))) {
    return rows;
  }
  const formulas = range.getFormulas();
  rows.forEach((row, index) => {
    for (const column of columns) {
      const value = row[column];
      const match = formulas[index][column]?.match(/\+N\("(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)"\)$/i);
      if (match) row[column] = match[1];
      else if (value instanceof Date) row[column] = value.toISOString();
    }
  });
  return rows;
}

function timestampColumns_(headers) {
  return headers.flatMap((header, index) => TIMESTAMP_HEADERS.includes(header) ? [index] : []);
}

function commerceTable_(book, name, headers, writable) {
  const sheet = book.getSheetByName(name) || (writable ? book.insertSheet(name) : null);
  if (!sheet) return null;
  const width = Math.min(headers.length, sheet.getMaxColumns());
  const names = sheet.getLastRow() ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  if (names.length) {
    const legacyOrderHeader = name === 'Orders' && names.slice(4).every(value => value === '');
    const required = legacyOrderHeader ? headers.slice(0, 4) : headers;
    if (!required.every((header, index) => header === names[index])) {
      throw new Error(`Check the column headers in "${name}" before using the dashboard.`);
    }
  }
  if (writable && names[headers.length - 1] !== headers.at(-1)) {
    if (width < headers.length) sheet.insertColumnsAfter(width, headers.length - width);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    for (const column of timestampColumns_(headers)) {
      sheet.getRange(2, column + 1, sheet.getMaxRows() - 1).setNumberFormat(TIMESTAMP_FORMAT);
      sheet.setColumnWidth(column + 1, 180);
    }
  }
  return sheet;
}

function commerceValues_(values) {
  return { values: values.map(value => {
    let userEnteredValue;
    if (value instanceof Date) userEnteredValue = { formulaValue: timestampFormula_(value) };
    else if (typeof value === 'number') userEnteredValue = { numberValue: value };
    else userEnteredValue = { stringValue: String(value) };
    return { userEnteredValue };
  }) };
}

function timestampFormula_(date) {
  const localTime = Utilities.formatDate(date, TIMESTAMP_ZONE, "yyyy-MM-dd'T'HH:mm:ss");
  const serial = Date.parse(localTime + 'Z') / 86400000 + 25569;
  // N(text) adds zero to the sheet's local datetime and keeps the exact UTC instant for the API.
  return `=${serial}+N("${date.toISOString()}")`;
}

function appendCells_(sheet, values) {
  return { appendCells: { sheetId: sheet.getSheetId(), rows: [commerceValues_(values)], fields: 'userEnteredValue' } };
}

function setCells_(sheet, row, columnIndex, values) {
  return { updateCells: { start: { sheetId: sheet.getSheetId(), rowIndex: row - 1, columnIndex }, rows: [commerceValues_(values)], fields: 'userEnteredValue' } };
}

function applyCommerceWrites_(book, requests) {
  SpreadsheetApp.flush();
  Sheets.Spreadsheets.batchUpdate({ requests }, book.getId());
}
