const VISIT_PROGRAM_HEADERS = ['ShopCode', 'VisitTarget', 'Gift'];
const VISIT_HEADERS = ['EventID', 'Phone', 'Type', 'VisitDay', 'RecordedAt', 'Gift', 'VisitsUsed'];

function readVisitProgram_(book) {
  const sheet = commerceTable_(book, 'Visit Program', VISIT_PROGRAM_HEADERS, false);
  const row = commerceRows_(sheet, VISIT_PROGRAM_HEADERS)[0];
  if (!row?.[0]) return null;
  const qrImage = text_(sheet.getRange(2, 4, 1, 1).getValues()[0][0]);
  return { code: text_(row[0]), qrImage: photoId_(qrImage) ? qrImage : '', ...BARRAK.visitProgram({ target: row[1], gift: row[2] }) };
}

function readVisitEvents_(book) {
  const sheet = commerceTable_(book, 'Shop Visits', VISIT_HEADERS, false);
  return commerceRows_(sheet, VISIT_HEADERS).filter(row => row[0]).map(row => ({
    id: text_(row[0]), phone: text_(row[1]), type: text_(row[2]), day: text_(row[3]),
    recordedAt: row[4], gift: text_(row[5]), visitsUsed: Number(row[6]) || 0
  }));
}

function getVisitDashboard() {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const program = readVisitProgram_(book);
    const events = readVisitEvents_(book);
    const people = commerceRows_(commerceTable_(book, 'Customers', CUSTOMER_HEADERS, false), CUSTOMER_HEADERS);
    // Only customer accounts (finished SMS sign-in) can collect stamps.
    const profiles = people.filter(row => row[0] && row[3]).map(row => ({
      phone: text_(row[0]), firstName: text_(row[1]), lastName: text_(row[2])
    }));
    return { program, customers: BARRAK.visitCustomers(profiles, events, program) };
  });
}

function saveVisitProgram(request) {
  requireStaff_();
  const details = BARRAK.visitProgram(request, { saving: true });
  return withWriteLock_(() => {
    const book = openBook_();
    const previous = readVisitProgram_(book);
    const program = { code: previous?.code || Utilities.getUuid(), qrImage: previous?.qrImage || '', ...details };
    const sheet = commerceTable_(book, 'Visit Program', VISIT_PROGRAM_HEADERS, true);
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
  return withWriteLock_(() => customerVisits_(openBook_(), phone));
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
      const sheet = commerceTable_(book, 'Shop Visits', VISIT_HEADERS, true);
      applyCommerceWrites_(book, [appendCells_(sheet, [id, phone, 'visit', day, now.toISOString(), '', 0])]);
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
      const sheet = commerceTable_(book, 'Shop Visits', VISIT_HEADERS, true);
      applyCommerceWrites_(book, [appendCells_(sheet, [gift.id, gift.phone, gift.type, '', gift.recordedAt, gift.gift, gift.visitsUsed])]);
    }
    return gift;
  });
}
