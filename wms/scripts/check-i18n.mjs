// Checks the Russian interface text. Every text the app shows through t('…') and every data-i18n attribute in
// index.html must have an entry in app/js/i18n-ru.js, and no entry may be left unused.
//   node scripts/check-i18n.mjs            (from wms/)
//   node scripts/check-i18n.mjs --list     prints every text the app uses, one per line
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', 'app');
const jsDir = path.join(appDir, 'js');
const { RU } = await import(pathToFileURL(path.join(jsDir, 'i18n-ru.js')).href);

const unescape = (s) => s.replace(/\\(.)/g, '$1');
const LITERAL = /\bt\(\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;

const used = new Set();
for (const file of readdirSync(jsDir)) {
  if (!file.endsWith('.js') || file === 'i18n-ru.js') continue;
  const src = readFileSync(path.join(jsDir, file), 'utf8');
  for (const m of src.matchAll(LITERAL)) used.add(unescape(m[2]));
}
const html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
for (const m of html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)) used.add(m[1]);

if (process.argv.includes('--list')) {
  for (const s of [...used].sort()) console.log(s);
  process.exit(0);
}

const translated = new Set(Object.keys(RU));
const missing = [...used].filter((s) => !translated.has(s));
const unused = [...translated].filter((s) => !used.has(s));
const empty = [...translated].filter((s) => !String(RU[s]).trim());

for (const s of missing) console.log(`MISSING  ${s}`);
for (const s of unused) console.log(`UNUSED   ${s}`);
for (const s of empty) console.log(`EMPTY    ${s}`);
const ok = !missing.length && !unused.length && !empty.length;
console.log(ok ? `i18n: ${used.size} texts, all translated` : `i18n: ${missing.length} missing, ${unused.length} unused, ${empty.length} empty`);
process.exit(ok ? 0 : 1);
