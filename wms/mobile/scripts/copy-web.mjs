#!/usr/bin/env node
// Copies the web app (../app, the single copy of the code) into www/, the folder Capacitor packages
// into both the Android and the iOS app. www/ is generated and never committed.
import { cpSync, rmSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', '..', 'app');
const dest = path.resolve(here, '..', 'www');

// Secrets check first: a server-only key must never reach a phone.
const { execFileSync } = await import('node:child_process');
execFileSync(process.execPath, [path.resolve(here, '..', '..', 'scripts', 'check-secrets.mjs'), src], { stdio: 'inherit' });

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, {
  recursive: true,
  filter: (p) => path.basename(p) !== '_headers', // the web host's header file is not used in the apps
});

let files = 0;
const walk = (d) => { for (const e of readdirSync(d)) { const p = path.join(d, e); statSync(p).isDirectory() ? walk(p) : files++; } };
walk(dest);
console.log(`copied ${files} files from ${src} to ${dest}`);
