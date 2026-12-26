import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createWebsiteApi } from './website-api.mjs';

const root = new URL('../', import.meta.url);
const port = Number(process.env.BARRAK_PORT || 3000);
const host = process.env.BARRAK_HOST || '127.0.0.1';
const api = await createWebsiteApi(process.env, { port, host });
const pagePolicy = [
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/js/bootstrap.bundle.min.js https://cdn.jsdelivr.net/npm/libphonenumber-js@1.13.19/bundle/libphonenumber-min.js https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js",
  "style-src 'self' https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/css/bootstrap.min.css https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'"
].join('; ');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};

createServer({ headersTimeout: 10000, requestTimeout: 30000 }, async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (api.https) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
  let pathname;
  try {
    pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  } catch {
    response.writeHead(400).end('Invalid request.');
    return;
  }
  if (pathname === '/api/barrak') return api.handle(request, response);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (pathname === '/admin') {
    response.writeHead(302, { Location: '/admin/' }).end();
    return;
  }
  const path = pathname === '/' || pathname === '/admin/' ? `${pathname}index.html` : pathname;
  const type = types[extname(path)];
  const isPage = path === '/index.html' || path === '/admin/index.html';
  const isAsset = /^\/(?:assets|data)\/[a-z\d/_-]+\.[a-z]+$/i.test(path);
  if (type && (isPage || isAsset)) {
    try {
      let content = await readFile(new URL(`.${path}`, root));
      if (isPage) {
        response.setHeader('Content-Security-Policy', pagePolicy);
        response.setHeader('X-Frame-Options', 'DENY');
        response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        const liveApi = api.live ? ' data-barrak-api="/api/barrak"' : '';
        const staffApi = path === '/admin/index.html' ? ' data-barrak-staff-api="/api/barrak"' : '';
        content = content.toString('utf8').replace(/<body\b/, `<body${liveApi}${staffApi}`);
      }
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(content);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        response.writeHead(500).end('Unable to read the file.');
        return;
      }
    }
  }
  response.writeHead(404).end('Not found.');
}).listen(port, host, () => {
  console.log(`Barrak ${api.live ? 'Google Sheets' : 'browser preview'} on port ${port}. Staff at /admin/.`);
});
