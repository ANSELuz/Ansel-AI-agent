#!/usr/bin/env node
// Copies the web app (../app, the single copy of the code) into www/, the folder Capacitor packages
// into both the Android and the iOS app. www/ is generated and never committed.
//
// Optional: ANSEL_SUPABASE_URL and ANSEL_SUPABASE_ANON_KEY bake the project's connection into this build, so the
// app connects as soon as it is installed. Only the public project URL and the anon key may be given; a server-only
// key is refused. Users can still change the server on the app's setup screen.
// Also writes a build id (js/build.js) and version.json, which the web app uses to offer an update (app/js/update.js).
import { cpSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', '..', 'app');
const dest = path.resolve(here, '..', 'www');
const checker = path.resolve(here, '..', '..', 'scripts', 'check-secrets.mjs');

// Secrets check first: a server-only key must never reach a phone.
execFileSync(process.execPath, [checker, src], { stdio: 'inherit' });

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, {
  recursive: true,
  filter: (p) => path.basename(p) !== '_headers', // the web host's header file is not used in the apps
});

function bakeConnection(url, key) {
  let origin;
  try { origin = new URL(url).origin; } catch { throw new Error('ANSEL_SUPABASE_URL is not a valid address'); }
  if (new URL(origin).protocol !== 'https:') throw new Error('ANSEL_SUPABASE_URL must start with https://');
  const role = (() => {
    const parts = key.split('.');
    if (parts.length !== 3) return null;
    try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? null; } catch { return null; }
  })();
  const isPublic = role === 'anon' || /^sb_publishable_/.test(key);
  if (!isPublic) throw new Error('ANSEL_SUPABASE_ANON_KEY must be the anon (public) key, not a server-only key');

  const cfg = path.join(dest, 'js', 'config.js');
  let text = readFileSync(cfg, 'utf8');
  const before = text;
  text = text.replace("'https://YOUR-PROJECT-REF.supabase.co'", JSON.stringify(origin));
  text = text.replace("'YOUR-ANON-KEY'", JSON.stringify(key));
  if (text === before || /YOUR-PROJECT-REF|YOUR-ANON-KEY/.test(text)) throw new Error('config.js placeholders not found');
  writeFileSync(cfg, text);
  execFileSync(process.execPath, [checker, dest], { stdio: 'inherit' });
  console.log(`connection built in: ${origin}`);
}

if (process.env.ANSEL_SUPABASE_URL || process.env.ANSEL_SUPABASE_ANON_KEY) {
  if (!process.env.ANSEL_SUPABASE_URL || !process.env.ANSEL_SUPABASE_ANON_KEY) {
    throw new Error('set both ANSEL_SUPABASE_URL and ANSEL_SUPABASE_ANON_KEY, or neither');
  }
  bakeConnection(process.env.ANSEL_SUPABASE_URL.trim(), process.env.ANSEL_SUPABASE_ANON_KEY.trim());
}

// Build id: a hash of every file in www/, so it changes exactly when the app changes. The web app compares it with
// version.json on the server. Both files are written into www/ only; the source folder keeps build.js at 'dev'.
const listFiles = (dir, base = dir) => readdirSync(dir, { withFileTypes: true })
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  .flatMap((e) => (e.isDirectory()
    ? listFiles(path.join(dir, e.name), base)
    : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]));
const hash = createHash('sha256');
for (const rel of listFiles(dest)) {
  hash.update(rel); hash.update('\0'); hash.update(readFileSync(path.join(dest, rel))); hash.update('\0');
}
const build = hash.digest('hex').slice(0, 16);
writeFileSync(path.join(dest, 'js', 'build.js'),
  `// Written by copy-web.mjs: the build id of this copy of the app.\nexport const BUILD_ID = '${build}';\n`);
const served = listFiles(dest).filter((rel) => rel !== 'version.json');
writeFileSync(path.join(dest, 'version.json'), `${JSON.stringify({ build, files: served }, null, 1)}\n`);
console.log(`build id ${build}`);

let files = 0;
const walk = (d) => { for (const e of readdirSync(d)) { const p = path.join(d, e); statSync(p).isDirectory() ? walk(p) : files++; } };
walk(dest);
console.log(`copied ${files} files from ${src} to ${dest}`);
