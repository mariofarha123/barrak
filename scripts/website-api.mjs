import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createStaffAuth } from './staff-auth.mjs';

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
const maxStandardBody = 65536;
const uploadMethods = new Set(['createItem', 'saveItemPhoto', 'saveCatalogItem', 'saveVisitQr', 'completeCounterSale']);
const staffAuthMethods = new Set(['staffSession', 'signInStaff', 'signOutStaff', 'changeStaffPassword']);
const digest = value => createHash('sha256').update(value).digest();

function minuteLimit(max, maxBuckets = 4096) {
  let minute = -1;
  const buckets = new Map();
  return (key, now) => {
    const window = Math.floor(now / 60000);
    if (minute !== window) {
      buckets.clear();
      minute = window;
    }
    const count = buckets.get(key) || 0;
    if (count >= max || (!count && buckets.size >= maxBuckets)) return false;
    buckets.set(key, count + 1);
    return true;
  };
}

function normalizedIp(value) {
  const address = value?.trim().replace(/^::ffff:/i, '');
  return isIP(address) ? address : '';
}

export async function createWebsiteApi(env, { host = '127.0.0.1', port = 3000 } = {}) {
  const { BARRAK_APPS_SCRIPT_URL: endpoint, BARRAK_GATEWAY_KEY: key,
    BARRAK_STAFF_ACCESS: starter, BARRAK_SITE_ORIGIN: origin, BARRAK_STAFF_CREDENTIALS: staffFile,
    BARRAK_TRUSTED_PROXY: trustedProxy } = env;
  const live = [endpoint, key, origin].some(Boolean);
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const previewOrigins = ['127.0.0.1', 'localhost', '[::1]'].map(address => new URL(`http://${address}:${port}`).origin);
  const site = live ? new URL(origin || 'invalid:') : null;
  const local = !site || (site.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname));
  if (live && (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint || '') ||
      (key?.length || 0) < 32 || key.length > 256 || key !== key.trim() || key === starter ||
      site.origin !== origin || (!local && site.protocol !== 'https:'))) {
    throw new Error('Set BARRAK_APPS_SCRIPT_URL, BARRAK_GATEWAY_KEY and BARRAK_SITE_ORIGIN for live mode.');
  }
  if (local && !loopback) throw new Error('Use a loopback host for HTTP preview, or configure an HTTPS website origin.');
  const proxy = normalizedIp(trustedProxy);
  if (trustedProxy && !proxy) throw new Error('BARRAK_TRUSTED_PROXY must be the direct reverse proxy’s IP address.');
  const staffAuth = await createStaffAuth({
    file: staffFile || join(homedir(), '.barrak', 'staff-credentials.json'),
    starter, allowStarter: local, secure: !local, gatewayKey: key
  });
  const secure = local ? '' : '; Secure';
  const requestLimit = minuteLimit(600);
  const staffLoginLimit = minuteLimit(8);
  const smsLimit = minuteLimit(6);
  const globalSmsLimit = minuteLimit(30);
  const verificationLimit = minuteLimit(30);

  function clientAddress(request) {
    const peer = normalizedIp(request.socket.remoteAddress);
    if (proxy && peer === proxy) {
      const value = request.headers['x-forwarded-for'];
      if (typeof value === 'string') return normalizedIp(value.split(',').at(-1)) || peer;
    }
    return peer || 'unknown';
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

  function busy(response, error) {
    response.setHeader('Retry-After', '60');
    return reply(response, 429, { error });
  }

  async function handle(request, response) {
    const correctOrigin = live ? request.headers.origin === origin : previewOrigins.includes(request.headers.origin);
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return reply(response, 405, { error: 'This request is unavailable.' });
    }
    if (!correctOrigin) {
      return reply(response, 403, { error: 'This request is unavailable.' });
    }
    if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply(response, 415, { error: 'Send this request as JSON.' });
    }
    const now = Date.now();
    const address = clientAddress(request);
    if (!requestLimit(address, now)) return busy(response, 'Too many requests. Try again in a minute.');
    if (Number(request.headers['content-length']) > maxBody) {
      response.setHeader('Connection', 'close');
      return reply(response, 413, { error: 'The request is too large.' });
    }

    let payload;
    let size = 0;
    try {
      const chunks = [];
      // Keep the stream open long enough to send a 413 on an oversized chunked body.
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBody) {
          response.setHeader('Connection', 'close');
          return reply(response, 413, { error: 'The request is too large.' });
        }
        chunks.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return reply(response, 400, { error: 'Invalid request.' });
    }
    const { method, args } = payload || {};
    if (typeof method !== 'string' || !Array.isArray(args) || args.length > 8) {
      return reply(response, 400, { error: 'Invalid request.' });
    }
    if (size > maxStandardBody && !uploadMethods.has(method)) return reply(response, 413, { error: 'The request is too large.' });
    if (staffAuthMethods.has(method)) {
      if ((method === 'signInStaff' || method === 'changeStaffPassword') && !staffLoginLimit(address, now)) {
        return busy(response, 'Wait a minute before trying again.');
      }
      try {
        const auth = await staffAuth.request(method, args, request.headers.cookie);
        if (auth.cookie) response.setHeader('Set-Cookie', auth.cookie);
        if (auth.status === 429) return busy(response, auth.error);
        return reply(response, auth.status ?? 200, auth.error ? { error: auth.error } : { result: auth.result });
      } catch {
        return reply(response, 503, { error: 'Admin sign-in is temporarily unavailable. Try again shortly.' });
      }
    }

    const staff = staffMethods.has(method);
    if (staff && !staffAuth.allowed(request.headers.cookie)) return reply(response, 401, { error: 'Sign in as staff to continue.' });
    if (!live) return reply(response, 404, { error: 'This action requires a Google Sheets connection.' });
    if (!staff && !customerMethods.has(method)) return reply(response, 404, { error: 'This action is unavailable.' });
    const customerToken = /(?:^|;\s*)barrak_customer=([a-f0-9-]{72})(?:;|$)/i.exec(request.headers.cookie || '')?.[1];
    const customerSessionId = customerToken && digest(customerToken).toString('hex');
    if (method === 'getCustomerSession' && !customerToken) return reply(response, 200, { result: null });
    if (customerSessionMethods.has(method)) {
      if (!customerToken) {
        if (method === 'endCustomerSession') return reply(response, 200, { result: null });
        return reply(response, 401, { error: 'Your session expired. Sign in again.' });
      }
      if (method !== 'getCustomerSession' && args[0] !== customerSessionId) {
        return reply(response, 401, { error: 'Your session expired. Sign in again.' });
      }
      args[0] = customerToken;
      if (method === 'endCustomerSession') response.setHeader('Set-Cookie', customerCookie('', 0));
    }
    if (method === 'sendCustomerCode') {
      if (!smsLimit(address, now) || !globalSmsLimit('sms', now)) {
        return busy(response, 'SMS sign-in is busy. Try again in a minute.');
      }
    }
    if ((method === 'verifyCustomerCode' || method === 'completeCustomerRegistration') && !verificationLimit(address, now)) {
      return busy(response, 'Too many sign-in attempts. Try again in a minute.');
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
      if (customerSessionMethods.has(method) && body.error === 'Your session expired. Sign in again.') {
        response.setHeader('Set-Cookie', customerCookie('', 0));
        if (method === 'getCustomerSession') return reply(response, 200, { result: null });
        return reply(response, 401, { error: body.error });
      }
      if (method === 'getCustomerSession') {
        if (body.result) return reply(response, 200, { result: { id: customerSessionId, profile: body.result } });
      }
      return reply(response, 200, body);
    } catch {
      return reply(response, 502, { error: 'The shop connection is temporarily unavailable. Try again.' });
    }
  }
  return { live, https: !local, handle };
}
