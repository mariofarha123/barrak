const VERIFICATION_SECONDS = 600;
const SESSION_SECONDS = 21600;

function sendCustomerCode(details) {
  const phone = BARRAK.requirePhone(details?.phone);
  const firstName = text_(details.firstName);
  const lastName = text_(details.lastName);
  if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) {
    throw new Error('Enter a first and last name, up to 60 characters each.');
  }
  const cache = CacheService.getScriptCache();
  const cooldown = `sms:${phone}`;
  withWriteLock_(() => {
    if (cache.get(cooldown)) throw new Error('Wait one minute before requesting another code.');
    cache.put(cooldown, 'sent', 60);
  });
  const verification = verifyRequest_('Verifications', { To: phone, Channel: 'sms' });
  if (verification?.status !== 'pending' || !verification.sid) throw new Error('Could not send a code. Try again shortly.');

  const challenge = Utilities.getUuid();
  cache.put(`challenge:${challenge}`, JSON.stringify({ phone, firstName, lastName, sid: verification.sid }), VERIFICATION_SECONDS);
  return { challenge, phone };
}

function verifyCustomerCode(challenge, code) {
  const id = recordId_(challenge);
  if (!/^\d{6}$/.test(text_(code))) throw new Error('Enter the six-digit code from the SMS.');
  const cache = CacheService.getScriptCache();
  const pending = JSON.parse(cache.get(`challenge:${id}`));
  if (!pending) throw new Error('The code expired. Request a new code.');
  const verification = verifyRequest_('VerificationCheck', { VerificationSid: pending.sid, Code: text_(code) });
  if (verification?.status !== 'approved' || verification.to !== pending.phone) {
    throw new Error('That code could not be verified. Try again or request a new code.');
  }
  cache.remove(`challenge:${id}`);
  const { phone, firstName, lastName } = pending;
  withWriteLock_(() => {
    const book = openBook_();
    const existing = findCustomer_(book, phone);
    const sheet = commerceTable_(book, 'Customers', CUSTOMER_HEADERS, true);
    const values = [phone, firstName, lastName, new Date().toISOString()];
    applyCommerceWrites_(book, [existing ? setCells_(sheet, existing.row, 0, values) : appendCells_(sheet, values)]);
  });
  const token = `${Utilities.getUuid()}${Utilities.getUuid()}`;
  cache.put(`session:${token}`, phone, SESSION_SECONDS);
  return { token, profile: { phone, firstName, lastName } };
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
