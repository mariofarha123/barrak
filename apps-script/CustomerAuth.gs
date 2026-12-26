const VERIFICATION_SECONDS = 600;
const MAX_VERIFICATION_ATTEMPTS = 5;
const SESSION_SECONDS = 21600;

function sendCustomerCode(details) {
  const phone = BARRAK.requirePhone(details?.phone);
  const names = details.firstName === undefined && details.lastName === undefined ? null : BARRAK.customerNames(details);
  const cache = CacheService.getScriptCache();
  const cooldown = `sms:${phone}`;
  withWriteLock_(() => {
    if (cache.get(cooldown)) throw new Error('Wait one minute before requesting another code.');
    cache.put(cooldown, 'sent', 60);
  });
  const verification = verifyRequest_('Verifications', { To: phone, Channel: 'sms' });
  if (verification?.status !== 'pending' || !verification.sid) throw new Error('Could not send a code. Try again shortly.');

  const challenge = Utilities.getUuid();
  const expiresAt = Date.now() + VERIFICATION_SECONDS * 1000;
  cache.put(`challenge:${challenge}`, JSON.stringify({ phone, names, sid: verification.sid, expiresAt }), VERIFICATION_SECONDS);
  return { challenge, phone };
}

function verifyCustomerCode(challenge, code) {
  const id = recordId_(challenge);
  if (!/^\d{6}$/.test(text_(code))) throw new Error('Enter the six-digit code from the SMS.');
  const cache = CacheService.getScriptCache();
  const key = `challenge:${id}`;
  const pending = withWriteLock_(() => {
    const record = JSON.parse(cache.get(key));
    const now = Date.now();
    if (!record || (record.expiresAt && record.expiresAt <= now)) throw new Error('The code expired. Request a new code.');
    if ((record.attempts || 0) >= MAX_VERIFICATION_ATTEMPTS) throw new Error('Too many code attempts. Request a new code.');
    if (!record.expiresAt) record.expiresAt = now + VERIFICATION_SECONDS * 1000;
    record.attempts = (record.attempts || 0) + 1;
    cache.put(key, JSON.stringify(record), Math.ceil((record.expiresAt - now) / 1000));
    return record;
  });
  const verification = verifyRequest_('VerificationCheck', { VerificationSid: pending.sid, Code: text_(code) });
  if (verification?.status !== 'approved' || verification.to !== pending.phone) {
    throw new Error('That code could not be verified. Try again or request a new code.');
  }
  const { phone } = pending;
  const profile = withWriteLock_(() => {
    if (!cache.get(key) || pending.expiresAt <= Date.now()) throw new Error('The code expired. Request a new code.');
    const names = pending.names || (pending.firstName && BARRAK.customerNames(pending));
    const account = verifiedCustomer_(openBook_(), phone, names);
    cache.remove(key);
    return account;
  });
  if (profile) return customerSession_(profile);
  const registration = Utilities.getUuid();
  cache.put(`registration:${registration}`, phone, VERIFICATION_SECONDS);
  return { registration, phone };
}

function completeCustomerRegistration(registration, details) {
  const key = `registration:${recordId_(registration)}`;
  const names = BARRAK.customerNames(details);
  return withWriteLock_(() => {
    const cache = CacheService.getScriptCache();
    const phone = cache.get(key);
    if (!phone) throw new Error('Your verification expired. Request a new SMS code.');
    const session = customerSession_(verifiedCustomer_(openBook_(), phone, names));
    cache.remove(key);
    return session;
  });
}

function verifiedCustomer_(book, phone, names) {
  const existing = findCustomer_(book, phone);
  if (existing?.profile.verified) {
    const { firstName, lastName } = existing.profile;
    return { phone, firstName, lastName };
  }
  if (!names) return null;
  const sheet = commerceTable_(book, 'Customers', CUSTOMER_HEADERS, true);
  const values = [phone, names.firstName, names.lastName, new Date()];
  applyCommerceWrites_(book, [existing ? setCells_(sheet, existing.row, 0, values) : appendCells_(sheet, values)]);
  return { phone, ...names };
}

function customerSession_(profile) {
  const token = `${Utilities.getUuid()}${Utilities.getUuid()}`;
  CacheService.getScriptCache().put(`session:${token}`, profile.phone, SESSION_SECONDS);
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
  const phone = validSessionToken_(token) && CacheService.getScriptCache().get(`session:${token}`);
  if (!phone) throw new Error('Your session expired. Sign in again.');
  return phone;
}

function validSessionToken_(token) {
  return typeof token === 'string' && /^[a-f0-9-]{72}$/i.test(token);
}

function verifyRequest_(resource, payload) {
  const properties = PropertiesService.getScriptProperties();
  const key = properties.getProperty('TWILIO_API_KEY');
  const secret = properties.getProperty('TWILIO_API_SECRET');
  const service = properties.getProperty('TWILIO_VERIFY_SERVICE_SID');
  if (!key || !secret || !/^VA[a-f\d]{32}$/i.test(service || '')) throw new Error('SMS sign-in is unavailable. Contact the shop.');
  const response = UrlFetchApp.fetch(`https://verify.twilio.com/v2/Services/${service}/${resource}`, {
    method: 'post',
    headers: { Authorization: `Basic ${Utilities.base64Encode(`${key}:${secret}`)}` },
    payload,
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  return status >= 200 && status < 300 ? JSON.parse(response.getContentText()) : null;
}
