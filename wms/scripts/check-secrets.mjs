#!/usr/bin/env node
// Fails if the frontend folder contains a secret: the server-only key, a private key, a database URL with a
// password, a hard-coded password, or a JWT whose role is not anon or authenticated.
// Run it before every deploy:   node scripts/check-secrets.mjs            (checks wms/app)
//                               node scripts/check-secrets.mjs <folder>
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || path.join(here, '..', 'app'));

// The last field says whether a line marked "check-secrets:allow" may name the item. The app itself has to
// name the server-only role to refuse such keys, so those lines carry the marker. Real key values, private
// keys, database passwords and JWTs are never allowed.
const ALLOW_MARK = 'check-secrets:allow';
const PATTERNS = [
  [/service_role/i, 'the server-only key role name', true],
  [/sb_secret_[A-Za-z0-9_-]{8,}/, 'a Supabase secret key value', false],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key', false],
  [/postgres(?:ql)?:\/\/[^\s:/]+:[^\s@/]+@/i, 'a database URL with a password', false],
  [/(?:password|passwd|secret)\s*[:=]\s*['"][^'"\s]{6,}['"]/i, 'a hard-coded password or secret', false],
];
const SKIP_DIRS = new Set(['vendor']); // third-party code, checked by its version and hash instead
const BINARY = /\.(png|jpe?g|webp|gif|ico|woff2?|ttf)$/i;

function jwtRole(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
}

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(p, out);
    } else if (!BINARY.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

const problems = [];
for (const file of walk(root, [])) {
  const text = readFileSync(file, 'utf8');
  const rel = path.relative(root, file);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const allowed = line.includes(ALLOW_MARK);
    for (const [re, what, allowable] of PATTERNS) {
      if (allowed && allowable) continue;
      if (re.test(line)) problems.push(`${rel}:${i + 1}: ${what}`);
    }
  });
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    const role = jwtRole(m[0]);
    if (role !== 'anon' && role !== 'authenticated') problems.push(`${rel}: a JWT with role "${role ?? 'unreadable'}"`);
  }
}

if (problems.length) {
  console.error('FAIL: possible secrets found in ' + root);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`OK: no secrets found in ${root} (vendor/ excluded)`);
