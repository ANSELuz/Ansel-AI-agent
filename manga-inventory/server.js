'use strict';

// Manga ombori — 2 ta sklad, qatorlar va tovarlar hisobi.
// Faqat Node.js (v22.13+) kerak: tashqi kutubxona o'rnatish shart emas.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'inventory.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Umumiy parol. Bo'sh bo'lsa, kirish so'ralmaydi (faqat lokal sinov uchun).
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const SESSION_COOKIE = 'ombor_session';
const SESSION_TOKEN = crypto.randomBytes(32).toString('hex'); // server qayta ishga tushsa, qayta kiriladi
// Kirish talab qilinmaydigan yo'llar: kirish sahifasi, PWA fayllari, ikonkalar.
const PUBLIC_PATHS = new Set(['/login.html', '/manifest.webmanifest', '/sw.js']);

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT = 200;
const MAX_QUANTITY = 1_000_000;
const WAREHOUSE_NAMES = ['1-sklad', '2-sklad'];

// ---------- Baza ----------

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS warehouses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS shelf_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_id INTEGER NOT NULL REFERENCES shelf_rows(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (row_id, name_key)
  );
`);

if (db.prepare('SELECT COUNT(*) AS n FROM warehouses').get().n === 0) {
  const insert = db.prepare('INSERT INTO warehouses (name) VALUES (?)');
  for (const name of WAREHOUSE_NAMES) insert.run(name);
}

// ---------- Yordamchilar ----------

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function cleanText(value, label) {
  if (typeof value !== 'string') throw new ApiError(400, `${label} kiritilishi shart`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw new ApiError(400, `${label} bo'sh bo'lmasligi kerak`);
  if (text.length > MAX_TEXT) throw new ApiError(400, `${label} ${MAX_TEXT} belgidan oshmasin`);
  return text;
}

function cleanQuantity(value, min) {
  if (!Number.isInteger(value) || value < min || value > MAX_QUANTITY) {
    throw new ApiError(400, `Miqdor ${min} dan ${MAX_QUANTITY} gacha butun son bo'lishi kerak`);
  }
  return value;
}

// Tovar nomini solishtirish uchun kalit (katta-kichik harf farqsiz).
const keyOf = (name) => name.toLowerCase();

function requireWarehouse(id) {
  const warehouse = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(id);
  if (!warehouse) throw new ApiError(404, 'Sklad topilmadi');
  return warehouse;
}

function requireRow(id) {
  const row = db.prepare('SELECT id, warehouse_id, name FROM shelf_rows WHERE id = ?').get(id);
  if (!row) throw new ApiError(404, 'Qator topilmadi');
  return row;
}

function requireItem(id) {
  const item = db.prepare('SELECT id, row_id, name, quantity FROM items WHERE id = ?').get(id);
  if (!item) throw new ApiError(404, 'Tovar topilmadi');
  return item;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError(413, "So'rov juda katta"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
      } catch {
        reject(new ApiError(400, "So'rov JSON formatida emas"));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

// ---------- API ----------

// Har bir handler [status, javob] qaytaradi. ctx = { params, body, query }.

function listWarehouses() {
  const warehouses = db.prepare(`
    SELECT w.id, w.name,
      (SELECT COUNT(*) FROM shelf_rows r WHERE r.warehouse_id = w.id) AS row_count,
      (SELECT COUNT(*) FROM items i JOIN shelf_rows r ON r.id = i.row_id
         WHERE r.warehouse_id = w.id) AS item_count,
      (SELECT COALESCE(SUM(i.quantity), 0) FROM items i JOIN shelf_rows r ON r.id = i.row_id
         WHERE r.warehouse_id = w.id) AS total_quantity,
      (SELECT COUNT(*) FROM items i JOIN shelf_rows r ON r.id = i.row_id
         WHERE r.warehouse_id = w.id AND i.quantity = 0) AS empty_count
    FROM warehouses w
    ORDER BY w.id
  `).all();
  return [200, warehouses];
}

function getWarehouse({ params: [id] }) {
  const warehouse = requireWarehouse(id);
  const rows = db.prepare(
    'SELECT id, name FROM shelf_rows WHERE warehouse_id = ? ORDER BY id'
  ).all(id);
  const items = db.prepare(`
    SELECT i.id, i.row_id, i.name, i.quantity
    FROM items i JOIN shelf_rows r ON r.id = i.row_id
    WHERE r.warehouse_id = ?
    ORDER BY i.name_key
  `).all(id);

  const byRow = new Map(
    rows.map((row) => [row.id, { id: row.id, name: row.name, items: [], total: 0 }])
  );
  for (const item of items) {
    const row = byRow.get(item.row_id);
    row.items.push({ id: item.id, name: item.name, quantity: item.quantity });
    row.total += item.quantity;
  }
  return [200, { warehouse, rows: [...byRow.values()] }];
}

function renameWarehouse({ params: [id], body }) {
  const warehouse = requireWarehouse(id);
  const name = cleanText(body.name, 'Sklad nomi');
  db.prepare('UPDATE warehouses SET name = ? WHERE id = ?').run(name, id);
  return [200, { ...warehouse, name }];
}

function searchWarehouse({ params: [id], query }) {
  requireWarehouse(id);
  const q = (query.get('q') || '').trim().toLowerCase().slice(0, MAX_TEXT);
  if (!q) return [200, { query: '', products: [] }];

  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const hits = db.prepare(`
    SELECT i.id, i.row_id, r.name AS row_name, i.name, i.name_key, i.quantity
    FROM items i JOIN shelf_rows r ON r.id = i.row_id
    WHERE r.warehouse_id = ? AND i.name_key LIKE ? ESCAPE '\\'
    ORDER BY i.name_key, r.id
  `).all(id, pattern);

  const products = new Map();
  for (const hit of hits) {
    let product = products.get(hit.name_key);
    if (!product) {
      product = { name: hit.name, total: 0, locations: [] };
      products.set(hit.name_key, product);
    }
    product.total += hit.quantity;
    product.locations.push({
      item_id: hit.id,
      row_id: hit.row_id,
      row_name: hit.row_name,
      quantity: hit.quantity,
    });
  }
  return [200, { query: q, products: [...products.values()].slice(0, 100) }];
}

function createRow({ params: [id], body }) {
  requireWarehouse(id);
  const name = cleanText(body.name, 'Qator nomi');
  const result = db.prepare('INSERT INTO shelf_rows (warehouse_id, name) VALUES (?, ?)').run(id, name);
  return [201, { id: Number(result.lastInsertRowid), warehouse_id: id, name }];
}

function renameRow({ params: [id], body }) {
  const row = requireRow(id);
  const name = cleanText(body.name, 'Qator nomi');
  db.prepare('UPDATE shelf_rows SET name = ? WHERE id = ?').run(name, id);
  return [200, { ...row, name }];
}

function deleteRow({ params: [id] }) {
  requireRow(id);
  db.prepare('DELETE FROM shelf_rows WHERE id = ?').run(id); // tovarlar CASCADE bilan o'chadi
  return [200, { ok: true }];
}

function addItem({ params: [id], body }) {
  const row = requireRow(id);
  const name = cleanText(body.name, 'Tovar nomi');
  const quantity = body.quantity === undefined ? 0 : cleanQuantity(body.quantity, 0);
  const key = keyOf(name);

  // Qatorda shu nomli tovar bo'lsa, yangi yozuv emas, miqdori qo'shiladi.
  db.prepare(`
    INSERT INTO items (row_id, name, name_key, quantity) VALUES (?, ?, ?, ?)
    ON CONFLICT (row_id, name_key)
    DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = datetime('now')
  `).run(row.id, name, key, quantity);

  const item = db.prepare(
    'SELECT id, row_id, name, quantity FROM items WHERE row_id = ? AND name_key = ?'
  ).get(row.id, key);
  return [201, item];
}

function adjustItem({ params: [id], body }) {
  const item = requireItem(id);
  const delta = body.delta;
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_QUANTITY) {
    throw new ApiError(400, "Miqdor noto'g'ri");
  }
  // Qoldiq manfiy bo'lib qolmasligi uchun shart bazaning o'zida tekshiriladi.
  const result = db.prepare(`
    UPDATE items SET quantity = quantity + ?, updated_at = datetime('now')
    WHERE id = ? AND quantity + ? >= 0
  `).run(delta, id, delta);
  if (result.changes === 0) {
    throw new ApiError(409, `Omborda yetarli emas: hozir ${item.quantity} ta bor`);
  }
  return [200, requireItem(id)];
}

function deleteItem({ params: [id] }) {
  requireItem(id);
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  return [200, { ok: true }];
}

const ROUTES = [
  ['GET', /^\/api\/warehouses$/, listWarehouses],
  ['GET', /^\/api\/warehouses\/(\d+)$/, getWarehouse],
  ['PATCH', /^\/api\/warehouses\/(\d+)$/, renameWarehouse],
  ['GET', /^\/api\/warehouses\/(\d+)\/search$/, searchWarehouse],
  ['POST', /^\/api\/warehouses\/(\d+)\/rows$/, createRow],
  ['PATCH', /^\/api\/rows\/(\d+)$/, renameRow],
  ['DELETE', /^\/api\/rows\/(\d+)$/, deleteRow],
  ['POST', /^\/api\/rows\/(\d+)\/items$/, addItem],
  ['POST', /^\/api\/items\/(\d+)\/adjust$/, adjustItem],
  ['DELETE', /^\/api\/items\/(\d+)$/, deleteItem],
];

async function handleApi(req, res, url) {
  const route = ROUTES.find(([method, pattern]) => method === req.method && pattern.test(url.pathname));
  if (!route) throw new ApiError(404, 'Manzil topilmadi');

  const match = url.pathname.match(route[1]);
  const body = req.method === 'POST' || req.method === 'PATCH' ? await readJson(req) : {};
  const [status, payload] = route[2]({
    params: match.slice(1).map(Number),
    body,
    query: url.searchParams,
  });
  sendJson(res, status, payload);
}

// ---------- Kirish (umumiy parol) ----------

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

function passwordMatches(given) {
  // Ikkala qiymat hash qilinadi: shunda uzunligi farqi ham vaqt orqali bilinmaydi.
  return crypto.timingSafeEqual(sha256(given), sha256(APP_PASSWORD));
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return cookies;
}

function isLoggedIn(req) {
  if (!APP_PASSWORD) return true;
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
  return token.length === SESSION_TOKEN.length
    && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(SESSION_TOKEN));
}

function cookieAttributes(req) {
  const secure = req.headers['x-forwarded-proto'] === 'https' || process.env.COOKIE_SECURE === '1';
  return `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

async function handleLogin(req, res) {
  if (!APP_PASSWORD) return sendJson(res, 200, { ok: true });
  const body = await readJson(req);
  if (typeof body.password !== 'string' || !passwordMatches(body.password)) {
    throw new ApiError(401, "Parol noto'g'ri");
  }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${SESSION_TOKEN}; ${cookieAttributes(req)}; Max-Age=2592000`);
  sendJson(res, 200, { ok: true });
}

function handleLogout(req, res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttributes(req)}; Max-Age=0`);
  sendJson(res, 200, { ok: true });
}

function handleSession(req, res) {
  sendJson(res, 200, { passwordRequired: Boolean(APP_PASSWORD), loggedIn: isLoggedIn(req) });
}

// ---------- Statik fayllar ----------

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, "Noto'g'ri so'rov");
  }
  if (pathname === '/') pathname = '/index.html';

  const filePath = path.join(PUBLIC_DIR, pathname);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 403, 'Taqiqlangan');

  fs.readFile(filePath, (err, data) => {
    if (err) return sendText(res, 404, 'Topilmadi');
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

// ---------- Server ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;

    if (pathname === '/api/login' && req.method === 'POST') return await handleLogin(req, res);
    if (pathname === '/api/logout' && req.method === 'POST') return handleLogout(req, res);
    if (pathname === '/api/session' && req.method === 'GET') return handleSession(req, res);

    const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith('/icons/');
    if (!isPublic && !isLoggedIn(req)) {
      if (pathname.startsWith('/api/')) return sendJson(res, 401, { error: 'Avval tizimga kiring' });
      res.writeHead(302, { Location: '/login.html' });
      return res.end();
    }

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
    } else {
      sendText(res, 405, 'Ruxsat etilmagan metod');
    }
  } catch (err) {
    if (err instanceof ApiError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    sendJson(res, 500, { error: 'Serverda xatolik yuz berdi' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Manga ombori ishga tushdi: http://localhost:${PORT}`);
  if (!APP_PASSWORD) {
    console.warn("Ogohlantirish: APP_PASSWORD o'rnatilmagan. Dastur parolsiz ochiq — internetga joylashda parol qo'ying.");
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
