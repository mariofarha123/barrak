import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const customerSessionMethods = new Set([
  'getCustomerSession', 'endCustomerSession', 'getCustomerDashboard',
  'getCustomerActivity', 'placeCustomerOrder', 'getCustomerItemPhoto', 'getCustomerVisits', 'recordCustomerVisit',
  'getCustomerWheel', 'spinWheel'
]);
const customerMethods = new Set(['sendCustomerCode', 'verifyCustomerCode', 'completeCustomerRegistration', ...customerSessionMethods]);
const staffMethods = new Set([
  'getDashboard', 'getStaffOrders', 'saveExchangeRate', 'createItem', 'saveItemPrice', 'saveItemPhoto', 'saveCatalogItem', 'deleteCatalogItem', 'getItemPhoto', 'lookupCustomer',
  'saveCatalogCategory', 'deleteCatalogCategory',
  'completeCounterSale', 'creditCounterSale', 'redeemPoints', 'editPickupOrder', 'updateOrderStatus', 'deleteOrder',
  'getVisitDashboard', 'saveVisitProgram', 'saveVisitQr', 'redeemVisitGift',
  'getWheelDashboard', 'saveWheel', 'startWheelRound', 'redeemWheelPrize'
]);
const maxBody = 2300000;
const staffSessionSeconds = 8 * 60 * 60;
const digest = value => createHash('sha256').update(value).digest();

export function createWebsiteApi(env) {
  const { BARRAK_APPS_SCRIPT_URL: endpoint, BARRAK_GATEWAY_KEY: key,
    BARRAK_STAFF_ACCESS: password, BARRAK_SITE_ORIGIN: origin } = env;
  if (![endpoint, key, password, origin].some(Boolean)) return null;

  const site = new URL(origin || 'invalid:');
  const local = site.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(site.hostname);
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint || '') ||
      (key?.length || 0) < 32 || (password?.length || 0) < 16 ||
      key === password || site.origin !== origin || (!local && site.protocol !== 'https:')) {
    throw new Error('Set BARRAK_APPS_SCRIPT_URL, BARRAK_GATEWAY_KEY, BARRAK_STAFF_ACCESS and BARRAK_SITE_ORIGIN for live mode.');
  }
  const sessions = new Map();
  const secure = local ? '' : '; Secure';
  const expectedPassword = digest(password);
  let loginWindow = 0;
  let loginAttempts = 0;
  let smsWindow = 0;
  let smsRequests = 0;

  function cookie(token, age) {
    return `barrak_staff=${token}; Path=/api/barrak; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
  }

  function customerCookie(token, age) {
    return `barrak_customer=${token}; Path=/api/barrak; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;
  }

  function reply(response, status, body) {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }).end(JSON.stringify(body));
  }

  return async function websiteApi(request, response) {
    if (request.method !== 'POST' || request.headers.origin !== origin ||
        request.headers['content-type'] !== 'application/json') {
      return reply(response, 403, { error: 'This request is unavailable.' });
    }

    let payload;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of request) {
        size += chunk.length;
        if (size > maxBody) return reply(response, 413, { error: 'The request is too large.' });
        chunks.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return reply(response, 400, { error: 'Invalid request.' });
    }
    const { method, args } = payload || {};
    if (!Array.isArray(args)) return reply(response, 400, { error: 'Invalid request.' });
    const token = /(?:^|;\s*)barrak_staff=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
    const now = Date.now();
    const staffSession = !!token && sessions.get(token) > now;

    if (method === 'staffSession') return reply(response, 200, { result: staffSession });
    if (method === 'signOutStaff') {
      sessions.delete(token);
      response.setHeader('Set-Cookie', cookie('', 0));
      return reply(response, 200, { result: true });
    }
    if (method === 'signInStaff') {
      if (now - loginWindow > 60000) {
        loginWindow = now;
        loginAttempts = 0;
      }
      if (loginAttempts >= 12) return reply(response, 429, { error: 'Wait a minute before trying again.' });
      if (typeof args[0] !== 'string' || args[0].length > 256 || !timingSafeEqual(digest(args[0]), expectedPassword)) {
        loginAttempts += 1;
        return reply(response, 403, { error: 'The staff access code is incorrect.' });
      }
      for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
      sessions.delete(token);
      const id = randomBytes(32).toString('hex');
      sessions.set(id, now + staffSessionSeconds * 1000);
      response.setHeader('Set-Cookie', cookie(id, staffSessionSeconds));
      return reply(response, 200, { result: true });
    }

    const staff = staffMethods.has(method);
    if (staff && !staffSession) return reply(response, 401, { error: 'Sign in as staff to continue.' });
    if (!staff && !customerMethods.has(method)) return reply(response, 404, { error: 'This action is unavailable.' });
    const customerToken = /(?:^|;\s*)barrak_customer=([a-f0-9-]{72})(?:;|$)/i.exec(request.headers.cookie || '')?.[1];
    const customerSessionId = customerToken && digest(customerToken).toString('hex');
    if (method === 'getCustomerSession' && !customerToken) return reply(response, 200, { result: null });
    if (customerSessionMethods.has(method) && customerToken) {
      if (method !== 'getCustomerSession' && args[0] !== customerSessionId) {
        return reply(response, 200, { error: 'Your session expired. Sign in again.' });
      }
      args[0] = customerToken;
      if (method === 'endCustomerSession') response.setHeader('Set-Cookie', customerCookie('', 0));
    }
    if (method === 'sendCustomerCode') {
      if (now - smsWindow > 60000) {
        smsWindow = now;
        smsRequests = 0;
      }
      if (smsRequests >= 30) return reply(response, 429, { error: 'SMS sign-in is busy. Try again in a minute.' });
      smsRequests += 1;
    }

    try {
      const signal = AbortSignal.timeout(25000);
      let upstream = await fetch(endpoint, {
        method: 'POST', redirect: 'manual', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, args, key, staff })
      });
      if (upstream.status === 302 || upstream.status === 303) {
        const location = new URL(upstream.headers.get('location'));
        if (location.origin !== 'https://script.googleusercontent.com') throw new Error('Unrecognized response.');
        await upstream.body?.cancel();
        upstream = await fetch(location, { redirect: 'error', signal });
      }
      if (!upstream.ok) throw new Error('Backend unavailable.');
      const body = await upstream.json();
      if (!body || (!Object.hasOwn(body, 'result') && !Object.hasOwn(body, 'error'))) throw new Error('Unexpected response.');
      if (method === 'verifyCustomerCode' && body.result?.registration) {
        const { registration, phone } = body.result;
        if (typeof registration !== 'string' || !/^[a-f0-9-]{36}$/i.test(registration) || !/^\+[1-9]\d{6,14}$/.test(phone)) {
          throw new Error('Unexpected registration.');
        }
        return reply(response, 200, { result: { registration, phone } });
      }
      if ((method === 'verifyCustomerCode' || method === 'completeCustomerRegistration') && body.result) {
        const { token, profile } = body.result;
        if (typeof token !== 'string' || !/^[a-f0-9-]{72}$/i.test(token) || !profile) throw new Error('Unexpected session.');
        response.setHeader('Set-Cookie', customerCookie(token, 21600));
        return reply(response, 200, { result: { id: digest(token).toString('hex'), profile } });
      }
      if (method === 'getCustomerSession') {
        if (body.error === 'Your session expired. Sign in again.') return reply(response, 200, { result: null });
        if (body.result) return reply(response, 200, { result: { id: customerSessionId, profile: body.result } });
      }
      return reply(response, 200, body);
    } catch {
      return reply(response, 502, { error: 'The shop connection is temporarily unavailable. Try again.' });
    }
  };
}
