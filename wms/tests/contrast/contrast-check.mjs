// TEST ONLY. Contrast check of the app's colours in both themes (WCAG 2.1). No browser needed.
//   node tests/contrast/contrast-check.mjs      (from wms/; reads app/css/app.css)
//   node tests/contrast/contrast-check.mjs -v   also prints every pair that passes
// Text must reach 4.5 : 1. Large figures and focus rings must reach 3 : 1.
// Two kinds of pairs are checked: the palette pairs (text, muted text, figures and buttons on each surface), and every
// rule of app.css that sets a text colour and a background, both as written and with the dark theme's overrides applied.
// Backgrounds with transparency, gradients and images are not checked here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.resolve(here, '..', '..', 'app', 'css', 'app.css');
const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const verbose = process.argv.includes('-v');

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function channels(hex) {
  let h = hex.slice(1).toLowerCase();
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function luminance(hex) {
  const lin = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Every "selector { declarations }" of the file. Rules inside @media are read too; the @media line itself is not a rule.
function parseRules(text) {
  const out = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = {};
    for (const part of m[2].split(';')) {
      const i = part.indexOf(':');
      if (i < 0) continue;
      decls[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    for (const sel of m[1].trim().split(',').map((s) => s.trim()).filter(Boolean)) out.push({ sel, decls });
  }
  return out;
}

const rules = parseRules(css);
const DARK = '[data-theme="dark"]';

// The palette of each theme: :root is the light theme; the dark block overrides some of its tokens.
const light = {};
const dark = {};
for (const r of rules) {
  if (r.sel === ':root') Object.assign(light, Object.fromEntries(Object.entries(r.decls).filter(([k]) => k.startsWith('--'))));
  if (r.sel === DARK) Object.assign(dark, Object.fromEntries(Object.entries(r.decls).filter(([k]) => k.startsWith('--'))));
}
const palettes = { light, dark: { ...light, ...dark } };

// A colour as hex: a hex value, or a palette token (var(--name)) resolved in this theme. Anything else is not checked.
function colourOf(value, palette, depth = 0) {
  if (!value || depth > 5) return null;
  const v = value.trim();
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) return palette[ref[1]] ? colourOf(palette[ref[1]], palette, depth + 1) : null;
  return HEX.test(v) ? v.toLowerCase() : null;
}

// The rules of one theme, keyed by selector. The base rules come first; in the dark theme the dark rules of the same
// selector are written on top of them, as the cascade does (an attribute selector always wins over a base rule).
function rulesFor(themeName) {
  const merged = new Map();
  const apply = (key, decls, sel) => merged.set(key, { ...(merged.get(key) || {}), ...decls, _sel: sel });
  const isToken = (sel) => sel.startsWith(':root') || sel === 'html' || sel === 'body' || sel === DARK || sel.startsWith('@');
  for (const r of rules) {
    if (isToken(r.sel) || r.sel.includes(DARK) || r.sel.includes('[data-theme="light"]')) continue;
    apply(r.sel, r.decls, r.sel);
  }
  if (themeName === 'dark') {
    for (const r of rules) {
      if (!r.sel.includes(DARK)) continue;
      const key = r.sel.replace(/^html\[data-theme="dark"\]\s*/, '').replace(/^\[data-theme="dark"\]\s*/, '');
      if (key) apply(key, r.decls, r.sel);
    }
  }
  return merged;
}

// Pairs the palette must satisfy in each theme: [label, text, background, minimum]. Values starting with # are literal.
const PALETTE_PAIRS = [
  ['text on page', 'text', 'bg', 4.5],
  ['text on card', 'text', 'card', 4.5],
  ['text on raised surface', 'text', 'raised', 4.5],
  ['muted text on page', 'muted', 'bg', 4.5],
  ['muted text on card', 'muted', 'card', 4.5],
  ['muted text on raised surface', 'muted', 'raised', 4.5],
  ['links and figures on card', 'blue', 'card', 4.5],
  ['links and figures on page', 'blue', 'bg', 4.5],
  ['plus figures on card', 'green', 'card', 4.5],
  ['warning text on card', 'amber', 'card', 4.5],
  ['bad text on card', 'red', 'card', 4.5],
  ['purple text on card', 'purple', 'card', 4.5],
  ['primary button text', 'onpill', 'pill', 4.5],
  ['header text', 'sink', 'deep', 4.5],
  ['header small text', 'smuted', 'deep', 4.5],
  ['header badge text', 'gold', 'deep', 4.5],
  ['error toast text', 'sink', '#a12020', 4.5],
  ['focus ring on page', 'blue', 'bg', 3],
  ['focus ring on card', 'blue', 'card', 3],
];

let checked = 0;
const failures = [];
const passes = [];

function check(theme, label, fg, bg, min) {
  checked += 1;
  const r = contrast(fg, bg);
  const line = `${theme.padEnd(5)} ${label}: ${fg} on ${bg} = ${r.toFixed(2)} : 1 (min ${min})`;
  if (r + 1e-9 >= min) passes.push(line);
  else failures.push(line);
}

for (const theme of ['light', 'dark']) {
  const palette = palettes[theme];
  for (const [label, t, b, min] of PALETTE_PAIRS) {
    const fg = colourOf(`var(--${t})`, palette);
    const bg = b.startsWith('#') ? b : colourOf(`var(--${b})`, palette);
    if (!fg || !bg) {
      failures.push(`${theme.padEnd(5)} ${label}: a palette token is missing (${t}, ${b})`);
      checked += 1;
      continue;
    }
    check(theme, label, fg, bg, min);
  }
  for (const [sel, decls] of rulesFor(theme)) {
    const bg = colourOf(decls.background || decls['background-color'], palette);
    const fg = colourOf(decls.color, palette);
    if (!bg || !fg) continue;
    check(theme, `rule ${sel}`, fg, bg, 4.5);
  }
}

for (const line of passes) if (verbose) console.log(`PASS  ${line}`);
for (const line of failures) console.log(`FAIL  ${line}`);
console.log(`\n${checked} colour pairs checked: ${checked - failures.length} pass, ${failures.length} below the minimum.`);
process.exitCode = failures.length ? 1 : 0;
