// Joins the backend into one file to paste into Apps Script, next to its manifest.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/google-sheets/', root);
const files = ['assets/js/workflow.js', ...['Code', 'Commerce', 'CustomerAuth', 'Direct', 'Visits', 'Wheel', 'Tables', 'Cleanup', 'Gateway'].map(name => `apps-script/${name}.gs`)];

await mkdir(output, { recursive: true });
const sources = await Promise.all(files.map(async file => `// ---- ${file}\n${await readFile(new URL(file, root), 'utf8')}`));
await Promise.all([
  writeFile(new URL('Code.gs', output), sources.join('\n')),
  copyFile(new URL('apps-script/appsscript.json', root), new URL('appsscript.json', output))
]);
console.log('Paste dist/google-sheets/Code.gs and appsscript.json into Apps Script.');
