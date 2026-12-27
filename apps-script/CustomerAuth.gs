const CUSTOMER_SETUP_SECONDS = 900;
const CUSTOMER_SETUP_ATTEMPTS = 5;
const SESSION_SECONDS = 21600;
const VERIFIER_HEADER = 'PasswordVerifier';
const VERIFIER_COLUMN = 5;
const VERIFIER_PATTERN = /^[a-f0-9]{32}\.[a-f0-9]{64}$/;
const SETUP_ERROR = 'That setup code is invalid or expired. Ask the cashier for a new code.';

function issueCustomerSetup_(value, mode, proof) {
  requireStaff_();
  const phone = BARRAK.requirePhone(value);
  if (!['create', 'reset'].includes(mode) || !/^[a-f0-9]{64}$/.test(proof)) throw new Error('Invalid setup request.');
  return withWriteLock_(() => {
    const account = customerAccount_(openBook_(), phone);
    if (mode === 'create' && account) throw new Error('This customer already has an account. Look them up again.');
    if (mode === 'reset' && !account) throw new Error('There is no account for this number yet. Look up the customer again.');
    const expiresAt = Date.now() + CUSTOMER_SETUP_SECONDS * 1000;
    CacheService.getScriptCache().put(`customer-setup:${phone}`, JSON.stringify({ mode, proof, expiresAt, attempts: 0 }), CUSTOMER_SETUP_SECONDS);
    return { expiresAt };
  });
}

function activateCustomerAccount_(request) {
  const phone = BARRAK.requirePhone(request?.phone);
  const { mode, proof, verifier } = request;
  if (!['create', 'reset'].includes(mode) || !VERIFIER_PATTERN.test(verifier)) throw new Error('Invalid setup request.');
  const names = mode === 'create' ? BARRAK.customerNames(request) : null;
  return withWriteLock_(() => {
    const cache = CacheService.getScriptCache();
    const key = `customer-setup:${phone}`;
    const setup = JSON.parse(cache.get(key));
    if (!setup || setup.expiresAt <= Date.now() || setup.attempts >= CUSTOMER_SETUP_ATTEMPTS) throw new Error(SETUP_ERROR);
    if (setup.mode !== mode || !gatewayKeyMatches_(proof, setup.proof)) {
      setup.attempts += 1;
      cache.put(key, JSON.stringify(setup), Math.max(1, Math.ceil((setup.expiresAt - Date.now()) / 1000)));
      throw new Error(SETUP_ERROR);
    }
    const session = saveCustomerAccount_(openBook_(), phone, mode, names, verifier);
    cache.remove(key);
    return session;
  });
}

// Runs inside the write lock.
function saveCustomerAccount_(book, phone, mode, names, verifier) {
  const existing = findCustomer_(book, phone);
  if (Boolean(existing?.profile.verified) !== (mode === 'reset')) throw new Error(SETUP_ERROR);
  const ready = tableGroup_('shop').Customers?.[0]?.[VERIFIER_COLUMN - 1] === VERIFIER_HEADER;
  const sheet = ready ? writeTarget_(book, 'Customers', CUSTOMER_HEADERS) : commerceTable_(book, 'Customers', CUSTOMER_HEADERS, true);
  if (!ready) {
    customerVerifierColumn_(sheet);
    CacheService.getScriptCache().remove('sheet-ids');
  }
  let profile;
  let write;
  if (mode === 'reset') {
    const { firstName, lastName } = existing.profile;
    profile = { phone, firstName, lastName };
    write = setCells_(sheet, existing.row, VERIFIER_COLUMN - 1, [verifier]);
  } else {
    profile = { phone, ...names };
    const values = [phone, names.firstName, names.lastName, new Date(), verifier];
    write = existing ? setCells_(sheet, existing.row, 0, values) : appendCells_(sheet, values);
  }
  if (mode === 'reset') CacheService.getScriptCache().remove(`customer-version:${phone}`);
  applyCommerceWrites_(book, [write]);
  return customerSession_(profile, verifier);
}

function customerVerifierColumn_(sheet) {
  if (sheet.getMaxColumns() < VERIFIER_COLUMN) sheet.insertColumnsAfter(VERIFIER_COLUMN - 1, 1);
  const cell = sheet.getRange(1, VERIFIER_COLUMN);
  const heading = cell.getValue();
  if (heading === VERIFIER_HEADER) return;
  if (heading) throw new Error('Check the customer credential column in the Customers sheet.');
  cell.setValue(VERIFIER_HEADER);
  sheet.hideColumns(VERIFIER_COLUMN);
}

function customerVerifier_(row) {
  const table = tableGroup_('shop').Customers;
  const heading = table?.[0]?.[VERIFIER_COLUMN - 1] ?? '';
  if (heading && heading !== VERIFIER_HEADER) throw new Error('Check the customer credential column in the Customers sheet.');
  const value = heading ? table[row - 1]?.[VERIFIER_COLUMN - 1] : '';
  return VERIFIER_PATTERN.test(value) ? value : null;
}

function getCustomerVerifier_(value) {
  const phone = BARRAK.requirePhone(value);
  const book = openBook_();
  const account = customerAccount_(book, phone);
  return account ? customerVerifier_(account.row) : null;
}

function openCustomerSession_(value, verifier) {
  const phone = BARRAK.requirePhone(value);
  return withWriteLock_(() => {
    const book = openBook_();
    const account = customerAccount_(book, phone);
    if (!account || !VERIFIER_PATTERN.test(verifier) || customerVerifier_(account.row) !== verifier) {
      throw new Error('The phone number or password is incorrect.');
    }
    const { firstName, lastName } = account.profile;
    return customerSession_({ phone, firstName, lastName }, verifier);
  });
}

// Removes the account with its points, stamps and unused prizes. Sales, the points history and collected prizes stay
// without the phone number, so order totals and prize stock remain right.
function deleteCustomer(value) {
  requireStaff_();
  const phone = BARRAK.requirePhone(value);
  return withWriteLock_(() => {
    const book = openBook_();
    const theirs = (name, headers) => {
      const column = headers.indexOf('Phone');
      return tableRows_(name, headers).flatMap((row, index) =>
        row[column] && BARRAK.normalizePhone(text_(row[column])) === phone ? [{ row, line: index + 2 }] : []);
    };
    const orders = theirs('Orders', ORDER_HEADERS);
    BARRAK.checkCustomerDeletion(orders.map(({ row }) => ({ status: row[2] })));
    const changes = [];
    const removals = [];
    const change = (name, headers, lines, column, values) => {
      if (!lines.length) return;
      const sheet = writeTarget_(book, name, headers);
      for (const { line } of lines) changes.push(setCells_(sheet, line, column, values));
    };
    const remove = (name, headers, lines) => {
      if (!lines.length) return;
      const sheetId = writeTarget_(book, name, headers).getSheetId();
      // From the bottom up, so a removed row does not move the ones still to remove.
      for (const { line } of [...lines].reverse()) {
        removals.push({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: line - 1, endIndex: line } } });
      }
    };
    const spins = theirs('Wheel Spins', WHEEL_SPIN_HEADERS);
    const collected = ({ row }) => row[9] === 'Redeemed';
    change('Orders', ORDER_HEADERS, orders, 5, ['', BARRAK.deletedCustomer]);
    change('LoyaltyLedger', LEDGER_HEADERS, theirs('LoyaltyLedger', LEDGER_HEADERS), 1, ['']);
    change('Wheel Spins', WHEEL_SPIN_HEADERS, spins.filter(collected), 3, ['', BARRAK.deletedCustomer]);
    remove('Wheel Spins', WHEEL_SPIN_HEADERS, spins.filter(spin => !collected(spin)));
    remove('Shop Visits', VISIT_HEADERS, theirs('Shop Visits', VISIT_HEADERS));
    remove('Customers', CUSTOMER_HEADERS, theirs('Customers', CUSTOMER_HEADERS));
    if (changes.length || removals.length) applyCommerceWrites_(book, [...changes, ...removals]);
    CacheService.getScriptCache().removeAll([`customer-version:${phone}`, `customer-setup:${phone}`]);
    clearAttempts_(phone);
    return { phone, deleted: true };
  });
}

function customerSession_(profile, verifier) {
  const token = `${Utilities.getUuid()}${Utilities.getUuid()}`;
  const version = verifier.slice(0, 32);
  CacheService.getScriptCache().putAll({
    [`customer-version:${profile.phone}`]: version,
    [`session:${token}`]: JSON.stringify({ phone: profile.phone, version })
  }, SESSION_SECONDS);
  return { token, profile };
}

function endCustomerSession(token) {
  if (validSessionToken_(token)) CacheService.getScriptCache().remove(`session:${token}`);
}

function getCustomerSession(token) {
  const phone = sessionPhone_(token);
  const profile = findCustomer_(openBook_(), phone)?.profile;
  if (!profile?.verified) throw new Error('Your session expired. Sign in again.');
  const { firstName, lastName } = profile;
  return { phone, firstName, lastName };
}

function sessionPhone_(token) {
  if (typeof token === 'string' && token.startsWith('c1.')) return directCustomerPhone_(token);
  const cache = CacheService.getScriptCache();
  const record = validSessionToken_(token) && cache.get(`session:${token}`);
  const session = record && record.startsWith('{') ? JSON.parse(record) : null;
  if (!session?.version || cache.get(`customer-version:${session.phone}`) !== session.version) {
    throw new Error('Your session expired. Sign in again.');
  }
  return session.phone;
}

function validSessionToken_(token) {
  return typeof token === 'string' && /^[a-f0-9-]{72}$/i.test(token);
}
