const VISIT_PROGRAM_HEADERS = ['ShopCode', 'VisitTarget', 'Gift'];
const VISIT_HEADERS = ['EventID', 'Phone', 'Type', 'VisitDay', 'RecordedAt', 'Gift', 'VisitsUsed'];

function readVisitProgram_(book) {
  const row = tableRows_('Visit Program', VISIT_PROGRAM_HEADERS)[0];
  if (!row?.[0]) return null;
  const qrImage = text_(tableGroup_('shop')['Visit Program'][1][3]);
  return { code: text_(row[0]), qrImage: photoId_(qrImage) ? qrImage : '', ...BARRAK.visitProgram({ target: row[1], gift: row[2] }) };
}

function readVisitEvents_(book) {
  return tableRows_('Shop Visits', VISIT_HEADERS).filter(row => row[0]).map(row => ({
    id: text_(row[0]), phone: text_(row[1]), type: text_(row[2]), day: text_(row[3]),
    recordedAt: row[4], gift: text_(row[5]), visitsUsed: Number(row[6]) || 0
  }));
}

function getVisitDashboard(includeAccountActivity) {
  requireStaff_();
  const book = openBook_();
  const program = readVisitProgram_(book);
  const events = readVisitEvents_(book);
  const people = tableRows_('Customers', CUSTOMER_HEADERS);
  // Only activated customer accounts can collect stamps.
  const profiles = people.filter(row => row[0] && row[3]).map(row => ({
    phone: text_(row[0]), firstName: text_(row[1]), lastName: text_(row[2])
  }));
  const customers = BARRAK.visitCustomers(profiles, events, program);
  if (includeAccountActivity === true) {
    const accounts = new Map(profiles.map(profile => [profile.phone, { ledger: [], pending: 0, orderCount: 0 }]));
    for (const order of readOrders_(book)) {
      const account = accounts.get(order.customerPhone);
      if (!account) continue;
      account.orderCount += 1;
      if (BARRAK.orderActive(order)) account.pending += order.pointsEarned;
    }
    for (const entry of ledgerRows_(book)) accounts.get(entry[1])?.ledger.push(entry);
    for (const customer of customers) {
      const account = accounts.get(customer.phone);
      if (!account) continue;
      customer.balance = pointBalance_(account.ledger);
      customer.pending = account.pending;
      customer.orderCount = account.orderCount;
    }
  }
  return { program, customers };
}

function saveVisitProgram(request) {
  requireStaff_();
  const details = BARRAK.visitProgram(request, { saving: true });
  return withWriteLock_(() => {
    const book = openBook_();
    const previous = readVisitProgram_(book);
    const program = { code: previous?.code || Utilities.getUuid(), qrImage: previous?.qrImage || '', ...details };
    const sheet = writeTarget_(book, 'Visit Program', VISIT_PROGRAM_HEADERS);
    applyCommerceWrites_(book, [setCells_(sheet, 2, 0, [program.code, program.target, program.gift])]);
    return program;
  });
}

function saveVisitQr(requestId, upload) {
  requireStaff_();
  const photo = photoUpload_(upload, recordId_(requestId));
  if (!photo) throw new Error('Choose a QR image.');
  return withWriteLock_(() => {
    const book = openBook_();
    const program = readVisitProgram_(book);
    if (!program) throw new Error('Save a visit reward before uploading a QR.');
    const qrImage = storePhoto_(photo);
    const sheet = namedSheet_(book, 'Visit Program');
    sheet.getRange(1, 4, 2, 1).setValues([['QrImage'], [qrImage]]);
    return { ...program, qrImage };
  });
}

function getCustomerVisits(token) {
  const phone = sessionPhone_(token);
  return customerVisits_(openBook_(), phone);
}

function customerVisits_(book, phone) {
  return BARRAK.visitProgress(readVisitEvents_(book).filter(event => event.phone === phone), readVisitProgram_(book));
}

function recordCustomerVisit(token, code) {
  const phone = sessionPhone_(token);
  return withWriteLock_(() => {
    const book = openBook_();
    const program = readVisitProgram_(book);
    if (!program || code !== program.code) throw new Error('This shop QR code is unavailable. Ask the cashier for the current code.');
    const now = new Date();
    const day = Utilities.formatDate(now, 'Asia/Beirut', 'yyyy-MM-dd');
    const id = `visit:${phone}:${day}`;
    const events = readVisitEvents_(book).filter(event => event.phone === phone);
    const recorded = !events.some(event => event.id === id);
    if (recorded) {
      const sheet = writeTarget_(book, 'Shop Visits', VISIT_HEADERS);
      applyCommerceWrites_(book, [appendCells_(sheet, [id, phone, 'visit', day, now, '', 0])]);
      events.push({ type: 'visit' });
    }
    return { ...BARRAK.visitProgress(events, program), recorded };
  });
}

function redeemVisitGift(request) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const events = readVisitEvents_(book);
    const gift = BARRAK.visitGift(events, readVisitProgram_(book), request);
    if (!events.some(event => event.id === gift.id)) {
      const sheet = writeTarget_(book, 'Shop Visits', VISIT_HEADERS);
      applyCommerceWrites_(book, [appendCells_(sheet, [gift.id, gift.phone, gift.type, '', new Date(gift.recordedAt), gift.gift, gift.visitsUsed])]);
    }
    return gift;
  });
}
