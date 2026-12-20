// Product pictures. A picture is read only when its place on a screen comes into view, so a list of a thousand products
// reads the few pictures that are shown, not all of them. A picture that was read is kept for a few minutes, and every
// write clears the kept pictures (api.js forgetCache).
import { query } from './api.js';
import { el } from './ui.js';

const KEEP_MS = 5 * 60 * 1000;
const MAX_KEPT = 300; // a picture is up to about 190 KB of text, so the memory stays bounded
const kept = new Map(); // product id -> { src, at }; src is '' when the product has no picture

function keep(id, src) {
  kept.delete(id);
  kept.set(id, { src, at: Date.now() });
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
}

// The kept picture: its address, '' when the product has none, or undefined when it is not known (or is too old).
function known(id) {
  const hit = kept.get(id);
  if (!hit) return undefined;
  if (Date.now() - hit.at > KEEP_MS) { kept.delete(id); return undefined; }
  return hit.src;
}

window.addEventListener('wms:data-changed', () => kept.clear());

// The pictures of these products: a Map of product id to picture address, only for the products that have one.
export async function photosFor(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const missing = unique.filter((id) => known(id) === undefined);
  const fetched = new Map();
  for (let i = 0; i < missing.length; i += 100) {
    const part = missing.slice(i, i + 100);
    const rows = await query('product_photos', (q) => q.in('product_id', part).limit(1000));
    const found = new Map(rows.map((r) => [r.product_id, r.photo]));
    for (const id of part) fetched.set(id, found.get(id) || '');
  }
  const out = new Map();
  for (const id of unique) {
    const src = fetched.has(id) ? fetched.get(id) : known(id);
    if (src) out.set(id, src);
  }
  for (const [id, src] of fetched) keep(id, src);
  return out;
}

// ---------- the picture slot of a list ----------
// The picture itself when it is kept; otherwise a placeholder that is filled in when it comes into view (at once,
// when the page cannot tell where it is).
const waiting = new Set(); // placeholders that are watched and not filled yet
const asked = new Map(); // product id -> placeholders that wait for its picture
let timer = null;
const seen = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      seen.unobserve(entry.target);
      ask(entry.target);
    }
  }, { rootMargin: '240px 0px' })
  : null;

export function photoSlot(id, cls) {
  const src = known(id);
  if (src) return el('img', { class: cls, src, alt: '' });
  const node = el('span', { class: cls + ' ph', 'aria-hidden': 'true', 'data-photo': id, 'data-slot': cls }, '📦');
  if (src === undefined) watch(node);
  return node;
}

function watch(node) {
  if (!seen) { ask(node); return; }
  if (waiting.size > 200) dropLeftBehind();
  waiting.add(node);
  seen.observe(node);
}

// Placeholders that were replaced by a newer screen are no longer watched.
function dropLeftBehind() {
  for (const node of waiting) {
    if (node.isConnected) continue;
    waiting.delete(node);
    seen?.unobserve(node);
  }
}

function ask(node) {
  const id = node.dataset.photo;
  if (!asked.has(id)) asked.set(id, []);
  asked.get(id).push(node);
  if (!timer) timer = setTimeout(fill, 30);
}

// The placeholders asked for in the last few milliseconds are filled together, with one request per 100 products.
async function fill() {
  timer = null;
  const batch = [...asked];
  asked.clear();
  let pics;
  try {
    pics = await photosFor(batch.map(([id]) => id));
  } catch {
    // The placeholders stay as they are; the next time the screen is drawn, it asks again.
    for (const [, nodes] of batch) for (const node of nodes) waiting.delete(node);
    return;
  }
  for (const [id, nodes] of batch) {
    const src = pics.get(id);
    for (const node of nodes) {
      waiting.delete(node);
      seen?.unobserve(node);
      if (!src || !node.isConnected) continue;
      node.replaceWith(el('img', { class: node.dataset.slot, src, alt: '' }));
    }
  }
}
