const ORDER_HEADERS = ['OrderID', 'SavedAt', 'Status', 'Items', 'Kind', 'Phone', 'CustomerName', 'PointsEarned', 'PointsSpent', 'UpdatedAt'];
const CUSTOMER_HEADERS = ['Phone', 'FirstName', 'LastName', 'VerifiedAt'];
const LEDGER_HEADERS = ['EventID', 'Phone', 'OrderID', 'PointsDelta', 'Reason', 'RecordedAt'];

function getStaffOrders() {
  requireStaff_();
  return BARRAK.staffQueue(readOrders_(openBook_()));
}

function getCustomerDashboard(token) {
  const phone = sessionPhone_(token);
  const book = openBook_();
  const { categories, items } = readCatalog_(book);
  return {
    categories,
    items: items.map(({ imageUrl, ...item }) => item),
    ...withWriteLock_(() => customerActivity_(book, phone))
  };
}

function getCustomerActivity(token) {
  const phone = sessionPhone_(token);
  return withWriteLock_(() => customerActivity_(openBook_(), phone));
}

function lookupCustomer(value) {
  requireStaff_();
  const phone = BARRAK.requirePhone(value);
  return withWriteLock_(() => {
    const book = openBook_();
    const match = findCustomer_(book, phone);
    return { phone, profile: match?.profile || null, balance: pointBalance_(book, phone) };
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

function redeemPoints(request) {
  requireStaff_();
  return writeOrder_(request, 'reward', BARRAK.requirePhone(request?.phone), 'Completed');
}

function saveOrder(request) {
  requireStaff_();
  return writeOrder_(request, 'counter', '', 'Open');
}

function completeOrder(orderId) {
  return updateOrderStatus(orderId, 'Completed');
}

function cancelOrder(orderId) {
  return updateOrderStatus(orderId, 'Cancelled');
}

function updateOrderStatus(orderId, status) {
  requireStaff_();
  const id = recordId_(orderId);
  return withWriteLock_(() => {
    const book = openBook_();
    const order = readOrders_(book).find(entry => entry.id === id);
    if (!order) throw new Error('This order could not be found.');
    if (order.status === status) return order;
    if (!BARRAK.orderActive(order) || (status !== 'Cancelled' && status !== BARRAK.nextStatus(order))) {
      throw new Error('This order changed. Refresh the order before updating it.');
    }
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    const updated = { ...order, status, updatedAt: new Date().toISOString() };
    const writes = [
      setCells_(sheet, order.row, 2, [status]),
      setCells_(sheet, order.row, 9, [updated.updatedAt])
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
      if (existing.kind !== kind || existing.customerPhone !== phone) throw new Error('This request has already been used.');
      return kind === 'reward' ? { ...existing, pointsRemaining: pointBalance_(book, phone) } : existing;
    }
    if (ledgerRows_(book).some(row => row[2] === id)) throw new Error('This order has already been processed.');
    const customer = phone ? findCustomer_(book, phone) : null;
    if (kind === 'customer' && !customer?.profile.verified) throw new Error('Your session expired. Sign in again.');

    const { items } = readCatalog_(book);
    const lines = BARRAK.orderLines(items, kind === 'reward' ? [{ itemId: request.itemId, quantity: 1 }] : request.lines);
    const contents = JSON.stringify(lines);
    if (contents.length > 50000) throw new Error('Split this order into smaller orders.');
    const pointsEarned = kind !== 'reward' && phone ? BARRAK.earnedPoints(lines) : 0;
    const pointsSpent = kind === 'reward' ? request.points : 0;
    let pointsRemaining;
    if (kind === 'reward') {
      if (!Number.isSafeInteger(pointsSpent) || pointsSpent < 1) throw new Error('Enter a positive whole number of points.');
      pointsRemaining = pointBalance_(book, phone) - pointsSpent;
      if (!customer || pointsRemaining < 0) throw new Error('The customer does not have enough available points.');
    }
    const customerName = customer ? `${customer.profile.firstName} ${customer.profile.lastName}`.trim() : '';
    const savedAt = new Date().toISOString();
    const order = { id, savedAt, status, lines, kind, customerPhone: phone, customerName, pointsEarned, pointsSpent, updatedAt: savedAt };
    const sheet = commerceTable_(book, 'Orders', ORDER_HEADERS, true);
    const writes = [appendCells_(sheet, [id, savedAt, status, contents, kind, phone, customerName, pointsEarned, pointsSpent, savedAt])];
    if (phone && !customer) writes.push(appendCells_(commerceTable_(book, 'Customers', CUSTOMER_HEADERS, true), [phone, '', '', '']));
    if (status === 'Completed' && pointsEarned) writes.push(pointEntry_(book, order, pointsEarned, 'credit'));
    if (pointsSpent) writes.push(pointEntry_(book, order, -pointsSpent, 'redeem'));
    applyCommerceWrites_(book, writes);
    return kind === 'reward' ? { ...order, pointsRemaining } : order;
  });
}

function customerActivity_(book, phone) {
  const orders = readOrders_(book).filter(order => order.customerPhone === phone);
  const pending = orders.filter(BARRAK.orderActive).reduce((total, order) => total + order.pointsEarned, 0);
  return { balance: pointBalance_(book, phone), pending, orders: orders.slice(0, 100) };
}

function addRefund_(book, order, writes) {
  if (order.kind !== 'reward' || !BARRAK.orderActive(order) || !order.pointsSpent) return;
  if (ledgerRows_(book).some(row => row[0] === `redeem:${order.id}`)) {
    writes.push(pointEntry_(book, order, order.pointsSpent, 'refund'));
  }
}

function pointEntry_(book, order, delta, reason) {
  const ledger = commerceTable_(book, 'LoyaltyLedger', LEDGER_HEADERS, true);
  return appendCells_(ledger, [`${reason}:${order.id}`, order.customerPhone, order.id, delta, reason, new Date().toISOString()]);
}

function pointBalance_(book, phone) {
  let balance = 0;
  for (const row of ledgerRows_(book)) {
    if (row[1] !== phone) continue;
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
  const index = rows.findIndex(row => row[0] === phone);
  if (index < 0) return null;
  const [, firstName, lastName, verified] = rows[index];
  return { row: index + 2, profile: { phone, firstName: text_(firstName), lastName: text_(lastName), verified: Boolean(verified) } };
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
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(headers.length, sheet.getMaxColumns())).getValues();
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
  }
  return sheet;
}

function commerceValues_(values) {
  return { values: values.map(value => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: String(value) } })) };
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
