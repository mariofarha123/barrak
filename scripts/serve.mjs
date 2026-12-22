import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createWebsiteApi } from './website-api.mjs';

const root = new URL('../', import.meta.url);
const port = Number(process.env.BARRAK_PORT || 3000);
const api = createWebsiteApi(process.env);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://127.0.0.1');
  if (pathname === '/api/barrak' && api) return api(request, response);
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
      if (isPage && api) content = content.toString('utf8').replace(/<body\b/, '<body data-barrak-api="/api/barrak"');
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
}).listen(port, process.env.BARRAK_HOST || '127.0.0.1', () => {
  console.log(`Barrak ${api ? 'Google Sheets' : 'browser preview'} on port ${port}. Staff at /admin/.`);
});
