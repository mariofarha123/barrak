// Sign-in for the website when the browser calls this web app directly, without a website server.
// Tokens are signed with a secret kept in Script Properties, so they stay valid after the cache clears.
const DIRECT_SECRET = 'BARRAK_SECRET';
const DIRECT_ADMIN = 'BARRAK_ADMIN';
const DIRECT_CUSTOMER_SECONDS = 90 * 24 * 60 * 60;
const DIRECT_STAFF_SECONDS = 12 * 60 * 60;
const DIRECT_WINDOW_SECONDS = 15 * 60;
const STAFF_EXPIRED = 'Sign in as staff to continue.';
const CUSTOMER_EXPIRED = 'Your session expired. Sign in again.';
const PIN_ERROR = 'The phone number or PIN is incorrect.';

// Run once from the Apps Script editor of the converted workbook. Running it again keeps the current password.
function setupBarrak() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Open Apps Script from the Barrak Google Sheet: Extensions → Apps Script.');
  const { items } = readCatalog_(book, { includeHidden: true });
  saveSetting_('SPREADSHEET_ID', book.getId());
  if (!setting_(DIRECT_SECRET)) saveSetting_(DIRECT_SECRET, `${Utilities.getUuid()}${Utilities.getUuid()}`);
  console.log(`Connected to "${book.getName()}" with ${items.length} items.`);
  if (setting_(DIRECT_ADMIN)) console.log('The admin password is unchanged. Run resetAdminPassword if you need a new one.');
  else resetAdminPassword();
}

// Run from the Apps Script editor if the admin password is lost. It ends every admin session.
function resetAdminPassword() {
  if (!setting_(DIRECT_SECRET)) throw new Error('Run setupBarrak first.');
  const password = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  saveAdminPassword_(password, true);
  clearAttempts_('admin');
  console.log(`Admin username: admin   Temporary password: ${password}`);
}

// Script Properties have a daily read limit, so the values every request needs are kept in the script cache.
function setting_(name) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(`setting:${name}`);
  if (cached) return cached;
  const value = PropertiesService.getScriptProperties().getProperty(name);
  if (value) cache.put(`setting:${name}`, value, 3600);
  return value;
}

function saveSetting_(name, value) {
  PropertiesService.getScriptProperties().setProperty(name, value);
  CacheService.getScriptCache().put(`setting:${name}`, value, 3600);
}

function directRequest_({ method, args, session }) {
  if (!setting_(DIRECT_SECRET)) throw new Error('The shop is not set up yet.');
  if (typeof method !== 'string' || !Array.isArray(args) || args.length > 8) throw new Error('Invalid request.');
  const own = (actions, name) => Object.prototype.hasOwnProperty.call(actions, name);
  const open = {
    staffSession: () => staffState_(session), signInStaff: signInStaffDirect_,
    signInCustomer: signInCustomerDirect_, activateCustomerAccount: activateCustomerDirect_
  };
  if (own(open, method)) return open[method](...args);

  const { customerActions, staffActions } = gatewayActions_();
  if (method === 'changeStaffPassword' || own(staffActions, method)) {
    const state = staffState_(session);
    if (!state.signedIn) throw new Error(STAFF_EXPIRED);
    if (method === 'changeStaffPassword') return changeStaffPasswordDirect_(...args);
    if (state.mustChangePassword) throw new Error('Change the temporary password first.');
    gatewayStaff_ = true;
    return method === 'issueCustomerSetup' ? issueCustomerSetupDirect_(...args) : staffActions[method](...args);
  }
  // These two trust the website server to check the password first.
  if (!own(customerActions, method) || ['getCustomerVerifier', 'openCustomerSession'].includes(method)) {
    throw new Error('This action is unavailable.');
  }
  return customerActions[method](...args);
}

function directHash_(purpose, value) {
  return Utilities.computeHmacSha256Signature(`${purpose}:${value}`, setting_(DIRECT_SECRET), Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function sameHash_(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let different = 0;
  for (let index = 0; index < left.length; index++) different |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return different === 0;
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function directToken_(kind, subject, version, seconds) {
  const body = `${kind}.${subject}.${version}.${Date.now() + seconds * 1000}`;
  return `${body}.${directHash_('token', body)}`;
}

function readDirectToken_(kind, token) {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 5 || parts[0] !== kind) return null;
  const [, subject, version, expires, signature] = parts;
  if (!sameHash_(signature, directHash_('token', parts.slice(0, 4).join('.'))) || Number(expires) <= Date.now()) return null;
  return { subject, version };
}

// Counts an attempt before the password is checked, so simultaneous guesses cannot slip past the limit.
function countAttempt_(name, max, error) {
  withWriteLock_(() => {
    const properties = PropertiesService.getScriptProperties();
    const key = `attempts:${name}`;
    const [count, until] = String(properties.getProperty(key) || '0:0').split(':').map(Number);
    const current = until > Date.now();
    if (current && count >= max) throw new Error(error);
    properties.setProperty(key, `${current ? count + 1 : 1}:${current ? until : Date.now() + DIRECT_WINDOW_SECONDS * 1000}`);
  });
}

function clearAttempts_(name) {
  PropertiesService.getScriptProperties().deleteProperty(`attempts:${name}`);
}

function saveAdminPassword_(password, mustChange) {
  const salt = newSalt_();
  saveSetting_(DIRECT_ADMIN, JSON.stringify({ salt, hash: directHash_('admin', `${salt}:${password}`), mustChange }));
}

function adminPasswordMatches_(password) {
  const { salt, hash } = JSON.parse(setting_(DIRECT_ADMIN));
  return typeof password === 'string' && password.length <= 256 && sameHash_(directHash_('admin', `${salt}:${password}`), hash);
}

function staffState_(token) {
  const session = readDirectToken_('s1', token);
  const admin = JSON.parse(setting_(DIRECT_ADMIN));
  const signedIn = Boolean(session && admin && session.version === admin.salt);
  return { signedIn, mustChangePassword: signedIn && admin.mustChange };
}

function staffSignedIn_() {
  const { salt, mustChange } = JSON.parse(setting_(DIRECT_ADMIN));
  return { signedIn: true, mustChangePassword: mustChange, token: directToken_('s1', 'admin', salt, DIRECT_STAFF_SECONDS) };
}

function signInStaffDirect_(username, password) {
  countAttempt_('admin', 20, 'Too many sign-in attempts. Try again in 15 minutes.');
  if (!adminPasswordMatches_(password) || username !== 'admin') throw new Error('The username or password is incorrect.');
  clearAttempts_('admin');
  return staffSignedIn_();
}

function changeStaffPasswordDirect_(current, next) {
  countAttempt_('admin', 20, 'Too many attempts. Try again in 15 minutes.');
  if (!adminPasswordMatches_(current)) throw new Error('The current password is incorrect.');
  if (typeof next !== 'string' || next.length < 8 || next.length > 256 || next === current || /^(barrak123|password|12345678)/i.test(next)) {
    throw new Error('Choose a different password with at least 8 characters.');
  }
  clearAttempts_('admin');
  saveAdminPassword_(next, false);
  return staffSignedIn_();
}

function newPin_(pin) {
  const steps = typeof pin === 'string' && /^\d{6}$/.test(pin) ? new Set([...pin].slice(1).map((digit, index) => digit - pin[index])) : null;
  if (!steps) throw new Error('Choose a PIN with 6 digits.');
  // One repeated step means 111111, 123456 or 654321.
  if (steps.size === 1 && Math.abs([...steps][0]) <= 1) throw new Error('Choose a PIN that is harder to guess.');
  return pin;
}

function pinVerifier_(phone, pin, salt = newSalt_()) {
  return `${salt}.${directHash_('pin', `${phone}:${salt}:${pin}`)}`;
}

function signedCustomer_({ profile }, verifier) {
  return { profile, token: directToken_('c1', profile.phone, verifier.slice(0, 32), DIRECT_CUSTOMER_SECONDS) };
}

function signInCustomerDirect_(details) {
  const phone = BARRAK.requirePhone(details?.phone);
  const verifier = getCustomerVerifier_(phone);
  if (!verifier) throw new Error(PIN_ERROR);
  countAttempt_(phone, 5, 'Too many wrong PINs. Try again in 15 minutes, or ask the cashier to reset your PIN.');
  if (typeof details.password !== 'string' || !sameHash_(pinVerifier_(phone, details.password.slice(0, 20), verifier.slice(0, 32)), verifier)) {
    throw new Error(PIN_ERROR);
  }
  clearAttempts_(phone);
  return signedCustomer_(openCustomerSession_(phone, verifier), verifier);
}

function activateCustomerDirect_(details) {
  const phone = BARRAK.requirePhone(details?.phone);
  const pin = newPin_(details.password);
  const verifier = pinVerifier_(phone, pin);
  if (details.mode === 'reset') {
    const code = typeof details.code === 'string' ? details.code.trim().toUpperCase() : '';
    const session = activateCustomerAccount_({ phone, mode: 'reset', verifier, proof: directHash_('setup', `${phone}:${code}`) });
    clearAttempts_(phone);
    return signedCustomer_(session, verifier);
  }
  const names = BARRAK.customerNames(details);
  // A repeated request, or a customer who forgot they signed up, opens the existing account with the right PIN.
  if (customerAccount_(openBook_(), phone)) {
    try {
      return signInCustomerDirect_(details);
    } catch (error) {
      if (error.message !== PIN_ERROR) throw error;
      throw new Error('This number already has an account. Sign in with its PIN, or ask the cashier to reset it.');
    }
  }
  countAttempt_('new-accounts', 60, 'Many people are signing up right now. Try again in a few minutes.');
  return signedCustomer_(withWriteLock_(() => saveCustomerAccount_(openBook_(), phone, 'create', names, verifier)), verifier);
}

function issueCustomerSetupDirect_(phone, mode) {
  const number = BARRAK.requirePhone(phone);
  const code = Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
  const { expiresAt } = issueCustomerSetup_(number, mode, directHash_('setup', `${number}:${code}`));
  return { code, expiresAt };
}

function directCustomerPhone_(token) {
  const session = readDirectToken_('c1', token);
  if (!session) throw new Error(CUSTOMER_EXPIRED);
  const cache = CacheService.getScriptCache();
  const key = `customer-version:${session.subject}`;
  let version = cache.get(key);
  if (!version) {
    version = (getCustomerVerifier_(session.subject) || '').slice(0, 32);
    if (version) cache.put(key, version, SESSION_SECONDS);
  }
  if (version !== session.version) throw new Error(CUSTOMER_EXPIRED);
  return session.subject;
}
