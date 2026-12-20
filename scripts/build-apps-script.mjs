import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/apps-script/', root);
const input = path => readFile(new URL(path, root), 'utf8');

let html = await input('admin/index.html');
for (const file of ['theme.css', 'admin.css']) {
  const css = await input(`assets/css/${file}`);
  html = html.replace(`<link rel="stylesheet" href="../assets/css/${file}">`, () => `<style>\n${css}</style>`);
}

for (const file of ['data.js', 'admin.js']) {
  const js = await input(`assets/js/${file}`);
  html = html.replace(`<script src="../assets/js/${file}"></script>`, () => `<script>\n${js}</script>`);
}

const logo = await readFile(new URL('assets/images/barrak-logo.png', root));
html = html.replace('../assets/images/barrak-logo.png', `data:image/png;base64,${logo.toString('base64')}`);

await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(new URL('Admin.html', output), html),
  copyFile(new URL('apps-script/Code.gs', root), new URL('Code.gs', output)),
  copyFile(new URL('apps-script/appsscript.json', root), new URL('appsscript.json', output))
]);
console.log('Apps Script files are ready in dist/apps-script.');
