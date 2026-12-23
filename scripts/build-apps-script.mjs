import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/apps-script/', root);
const input = path => readFile(new URL(path, root), 'utf8');

async function bundle(page, prefix, styles, script, pictures) {
  let html = await input(page);
  for (const file of ['theme.css', 'icons.css', styles]) {
    const css = await input(`assets/css/${file}`);
    html = html.replace(`<link rel="stylesheet" href="${prefix}assets/css/${file}">`, () => `<style>\n${css}</style>`);
  }
  for (const file of ['workflow.js', 'select.js', 'phone.js', 'data.js', 'catalog.js', 'wheel.js', script]) {
    const js = await input(`assets/js/${file}`);
    html = html.replace(`<script src="${prefix}assets/js/${file}"></script>`, () => `<script>\n${js}</script>`);
  }
  for (const file of pictures) {
    const bytes = await readFile(new URL(`assets/images/${file}`, root));
    const type = bytes[0] === 0xff ? 'image/jpeg' : 'image/png';
    html = html.replaceAll(`${prefix}assets/images/${file}`, `data:${type};base64,${bytes.toString('base64')}`);
  }
  return html;
}

await mkdir(output, { recursive: true });
const shop = await bundle('index.html', './', 'shop.css', 'shop.js', ['barrak-logo.png']);
await Promise.all([
  rm(new URL('Admin.html', output), { force: true }),
  writeFile(new URL('Shop.html', output), shop),
  copyFile(new URL('assets/js/workflow.js', root), new URL('Workflow.gs', output)),
  ...['Code.gs', 'Commerce.gs', 'CustomerAuth.gs', 'Visits.gs', 'Wheel.gs', 'Gateway.gs', 'appsscript.json'].map(file =>
    copyFile(new URL(`apps-script/${file}`, root), new URL(file, output)))
]);
console.log('Apps Script storefront and backend are ready in dist/apps-script.');
