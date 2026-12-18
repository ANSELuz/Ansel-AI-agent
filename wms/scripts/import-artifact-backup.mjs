#!/usr/bin/env node
// One-time import of an ANSEL UZ artifact backup (the JSON file the old warehouse page exports) into the WMS.
//
// What is imported:
//   warehouses            -> warehouses (codes made valid: upper case, letters, digits, dash)
//   rows (shelves)        -> locations of the same warehouse
//   items                 -> products (SKU = old code if valid, else IMP-n; old code kept in the description)
//   current quantities    -> one opening adjustment per 200 lines, so stock is in the ledger
// Not imported: photos (Phase 1), the old activity log (keep the JSON file as the archive).
//
// It uses an admin's own sign-in and the same RPCs as the app, so every rule of the database applies.
//
// Usage:
//   node scripts/import-artifact-backup.mjs backup.json --dry-run          (no server needed: prints the plan)
//   WMS_URL=https://<ref>.supabase.co WMS_ANON_KEY=<anon key> WMS_EMAIL=<admin email> WMS_PASSWORD=<password> \
//     node scripts/import-artifact-backup.mjs backup.json
//   add --resume only if an earlier run of this script stopped midway (see wms/README.md)
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const UNIT_MAP = {
  dona: 'dona', 'шт': 'dona', pcs: 'dona', kg: 'kg', litr: 'litr', l: 'litr', metr: 'metr', m: 'metr',
  m2: 'm2', 'm²': 'm2', 'kv.m': 'm2', quti: 'quti', qop: 'qop', rulon: 'rulon', juft: 'juft', komplekt: 'komplekt',
};
const CHUNK = 200;
const IMPORT_REF = 'ARTIFACT-IMPORT';

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const resume = args.includes('--resume');
if (!file) fail('Usage: node scripts/import-artifact-backup.mjs <backup.json> [--dry-run] [--resume]');

// ---------- read and validate the backup ----------
let data;
try {
  data = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  fail(`Cannot read ${file}: ${e.message}`);
}
if (data?.app !== 'ANSEL UZ' || !data.collections) fail('This is not an ANSEL UZ backup file.');
const warehouses = data.collections.warehouses || [];
const rows = data.collections.rows || [];
const items = data.collections.items || [];
const photos = items.filter((i) => i.photo).length;

// ---------- helpers ----------
const codeFrom = (raw, max) => {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
  return /^[A-Z0-9]/.test(s) ? s : '';
};
const skuFrom = (raw) => {
  const s = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(s) ? s : '';
};
function unique(base, used, max) {
  let candidate = base.slice(0, max);
  for (let n = 2; used.has(candidate); n++) {
    const suffix = `-${n}`;
    candidate = base.slice(0, max - suffix.length) + suffix;
  }
  used.add(candidate);
  return candidate;
}
const unitCode = (u) => UNIT_MAP[String(u || '').trim().toLowerCase()] || 'boshqa';
const money = (x) => Math.max(0, Math.min(1e12, Number(x) || 0));
const qty3 = (x) => Math.round(Number(x) * 1000) / 1000;
const uuidFrom = (text) => {
  const h = createHash('sha256').update(text).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// ---------- plan (pure, no server) ----------
const plan = { warehouses: [], locations: [], products: [], lines: [], skipped: [] };
const whUsed = new Set();
const whByArtifact = new Map();
for (const w of warehouses) {
  const code = unique(codeFrom(w.name, 20) || 'SKLAD', whUsed, 20);
  const entry = { code, name: String(w.name || code).trim().slice(0, 120) || code };
  whByArtifact.set(w.id, entry);
  plan.warehouses.push(entry);
}
const locUsed = new Map(); // warehouse code -> Set of location codes
const locByKey = new Map(); // "<warehouse code>|<location code>" -> true
const locKeyForRow = new Map();
function ensureLocation(whCode, code, name) {
  const key = `${whCode}|${code}`;
  if (!locByKey.has(key)) {
    locByKey.set(key, true);
    plan.locations.push({ warehouse: whCode, code, name });
  }
  return key;
}
for (const r of rows) {
  const wh = whByArtifact.get(r.warehouseId);
  if (!wh) { plan.skipped.push(`row ${r.name}: unknown warehouse`); continue; }
  if (!locUsed.has(wh.code)) locUsed.set(wh.code, new Set());
  const code = unique(codeFrom(r.name, 30) || 'RAF', locUsed.get(wh.code), 30);
  locKeyForRow.set(r.id, ensureLocation(wh.code, code, String(r.name || code).trim().slice(0, 120)));
}
const skuUsed = new Set();
items.forEach((it, index) => {
  const wh = whByArtifact.get(it.warehouseId) || plan.warehouses[0];
  if (!wh) { plan.skipped.push(`item ${it.name}: no warehouse`); return; }
  let locKey = locKeyForRow.get(it.rowId);
  if (!locKey) {
    if (!locUsed.has(wh.code)) locUsed.set(wh.code, new Set());
    locKey = ensureLocation(wh.code, unique('IMPORT', locUsed.get(wh.code), 30), 'Import (joy topilmadi)');
  }
  const oldCode = String(it.code || '').trim();
  const sku = unique(skuFrom(oldCode) || `IMP-${index + 1}`, skuUsed, 40);
  const notes = [];
  if (oldCode && sku !== oldCode.toUpperCase()) notes.push(`Asl kod: ${oldCode}`);
  if (unitCode(it.unit) === 'boshqa' && String(it.unit || '').trim()) notes.push(`Asl birlik: ${it.unit}`);
  if (it.note) notes.push(`Izoh: ${it.note}`);
  const name = String(it.name || '').trim().slice(0, 200) || 'Nomsiz tovar';
  const product = {
    sku, name, unit_code: unitCode(it.unit), min_stock: money(it.minQty),
    cost_price: money(it.costPrice), sale_price: money(it.salePrice),
    description: notes.join(' · ').slice(0, 2000), locKey,
  };
  plan.products.push(product);
  const q = qty3(it.qty);
  if (Number.isFinite(q) && q > 0) plan.lines.push({ sku, locKey, qty: Math.min(q, 1e9) });
});

const locationKeyToCode = new Map(plan.locations.map((l) => [`${l.warehouse}|${l.code}`, l]));
const summary = () => {
  console.log(`warehouses: ${plan.warehouses.length}, locations: ${plan.locations.length}, products: ${plan.products.length}`);
  console.log(`opening lines: ${plan.lines.length} (documents: ${Math.ceil(plan.lines.length / CHUNK)})`);
  console.log(`photos not imported: ${photos}; old activity-log entries not imported: ${(data.collections.log || []).length}`);
  for (const s of plan.skipped) console.log(`skipped: ${s}`);
};

if (dryRun) {
  summary();
  console.log('\nsample products:');
  for (const p of plan.products.slice(0, 5)) console.log(`  ${p.sku}  ${p.name}  [${p.unit_code}]  -> ${p.locKey}`);
  process.exit(0);
}

// ---------- write (admin sign-in, the app's RPCs) ----------
const { WMS_URL, WMS_ANON_KEY, WMS_EMAIL, WMS_PASSWORD } = process.env;
if (!WMS_URL || !WMS_ANON_KEY || !WMS_EMAIL || !WMS_PASSWORD) {
  fail('Set WMS_URL, WMS_ANON_KEY, WMS_EMAIL and WMS_PASSWORD (an active admin account).');
}
const base = WMS_URL.replace(/\/$/, '');

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { apikey: WMS_ANON_KEY, Authorization: `Bearer ${token || WMS_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) {
    const msg = json?.message || text || res.statusText;
    const details = json?.details ? ` (${json.details})` : '';
    throw new Error(`${method} ${path.split('?')[0]}: ${msg}${details}`);
  }
  return json;
}

// Reads every row in pages of 1000 (the API returns at most 1000 rows per request).
async function readAll(token, rel) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await call('GET', `/rest/v1/${rel}?select=*&order=id.asc&limit=1000&offset=${offset}`, undefined, token);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

async function main() {
  const login = await call('POST', '/auth/v1/token?grant_type=password', { email: WMS_EMAIL, password: WMS_PASSWORD });
  const token = login.access_token;
  const me = await call('GET', '/auth/v1/user', undefined, token);
  const profile = (await call('GET', `/rest/v1/profiles?select=*&id=eq.${me.id}`, undefined, token))[0];
  if (!profile || profile.role !== 'admin' || !profile.active) fail('The sign-in must be an active administrator.');

  const existingProducts = await readAll(token, 'products');
  const existingDocs = await call('GET', '/rest/v1/stock_documents?select=*&limit=1', undefined, token);
  const plannedSkus = new Set(plan.products.map((p) => p.sku));
  if (!resume) {
    if (existingProducts.length || existingDocs.length) {
      fail('The system already has products or stock documents. Import into an empty system, '
        + 'or use --resume only if an earlier run of this script stopped midway.');
    }
  } else {
    const foreign = existingProducts.filter((p) => !plannedSkus.has(p.sku));
    if (foreign.length) {
      fail(`--resume refused: ${foreign.length} product(s) were not created by this import, e.g. ${foreign[0].sku}.`);
    }
  }

  const whId = new Map();
  for (const existing of await readAll(token, 'warehouses')) whId.set(existing.code, existing.id);
  let createdWh = 0;
  for (const w of plan.warehouses) {
    if (whId.has(w.code)) continue;
    const row = await call('POST', '/rest/v1/rpc/save_warehouse', { p_id: null, p_expected_version: null,
      p_data: { code: w.code, name: w.name, active: true } }, token);
    whId.set(w.code, row.id);
    createdWh++;
  }

  const locId = new Map();
  for (const l of await readAll(token, 'locations')) locId.set(`${l.warehouse_id}|${l.code}`, l.id);
  let createdLoc = 0;
  for (const l of plan.locations) {
    const warehouse = whId.get(l.warehouse);
    if (locId.has(`${warehouse}|${l.code}`)) continue;
    const row = await call('POST', '/rest/v1/rpc/save_location', { p_id: null, p_expected_version: null,
      p_data: { warehouse_id: warehouse, code: l.code, name: l.name, active: true } }, token);
    locId.set(`${warehouse}|${l.code}`, row.id);
    createdLoc++;
  }
  const locationIdFor = (key) => {
    const l = locationKeyToCode.get(key);
    return locId.get(`${whId.get(l.warehouse)}|${l.code}`);
  };

  const productId = new Map(existingProducts.map((p) => [p.sku, p.id]));
  let createdProducts = 0;
  for (const p of plan.products) {
    if (productId.has(p.sku)) continue;
    const row = await call('POST', '/rest/v1/rpc/save_product', { p_id: null, p_expected_version: null, p_data: {
      sku: p.sku, barcode: null, name: p.name, unit_code: p.unit_code, category_id: null,
      min_stock: p.min_stock, cost_price: p.cost_price, sale_price: p.sale_price,
      description: p.description, active: true } }, token);
    productId.set(p.sku, row.id);
    createdProducts++;
  }

  // Opening quantities: one adjustment per chunk. The key comes from the chunk's content, so a repeat is "duplicate".
  const chunks = Math.ceil(plan.lines.length / CHUNK);
  let posted = 0;
  let duplicates = 0;
  for (let i = 0; i < chunks; i++) {
    const part = plan.lines.slice(i * CHUNK, (i + 1) * CHUNK);
    const key = uuidFrom(`wms-artifact-import:${i}:${part.map((l) => `${l.sku}@${l.locKey}=${l.qty}`).join(';')}`);
    const lines = part.map((l) => ({ product_id: productId.get(l.sku), location_id: locationIdFor(l.locKey), qty: l.qty }));
    const res = await call('POST', '/rest/v1/rpc/post_stock_document', {
      p_doc_type: 'adjustment', p_idempotency_key: key, p_lines: lines, p_partner_id: null,
      p_reference: IMPORT_REF, p_note: `Artifactdan boshlang'ich qoldiq (${i + 1}/${chunks})`,
    }, token);
    if (res.status === 'duplicate') duplicates++; else posted++;
  }

  const check = await call('POST', '/rest/v1/rpc/check_stock_integrity', {}, token);
  console.log(`warehouses created: ${createdWh}, locations created: ${createdLoc}, products created: ${createdProducts}`);
  console.log(`opening documents posted: ${posted}, already present (skipped): ${duplicates}`);
  console.log(`stock integrity mismatches: ${check.length}`);
  console.log(`photos not imported: ${photos}; old activity-log entries not imported: ${(data.collections.log || []).length}`);
  if (check.length) fail('Integrity check found mismatches. Do not use the new system until the administrator checks them.', 2);
}

main().catch((e) => fail(`Import stopped: ${e.message}\nFix the cause and run again with --resume (see wms/README.md).`, 1));
