'use strict';

// ANSEL Skladi — ombor hisobi: skladlar, qatorlar, tovarlar, foydalanuvchilar va tarix.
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
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT = 200;
const MAX_QUANTITY = 1_000_000;
const MIN_PASSWORD = 6;
const SESSION_DAYS = 30;
const SESSION_COOKIE = 'ombor_session';
const WAREHOUSE_NAMES = ['1-sklad', '2-sklad'];
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 5;
const PUBLIC_PATHS = new Set(['/login.html', '/manifest.webmanifest', '/sw.js', '/logo.png', '/api/login', '/api/session']);

// ---------- Baza ----------

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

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

  CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL,
    row_name TEXT,
    item_name TEXT,
    delta INTEGER NOT NULL DEFAULT 0,
    quantity_after INTEGER,
    note TEXT
  );
  CREATE INDEX IF NOT EXISTS movements_by_warehouse ON movements (warehouse_id, id);
`);

// Eski bazaga "kim o'zgartirdi" ustunini qo'shish (agar yo'q bo'lsa).
if (!db.prepare('PRAGMA table_info(items)').all().some((c) => c.name === 'updated_by')) {
  db.exec('ALTER TABLE items ADD COLUMN updated_by INTEGER');
}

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

function cleanText(value, label, max = MAX_TEXT) {
  if (typeof value !== 'string') throw new ApiError(400, `${label} kiritilishi shart`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw new ApiError(400, `${label} bo'sh bo'lmasligi kerak`);
  if (text.length > max) throw new ApiError(400, `${label} ${max} belgidan oshmasin`);
  return text;
}

function cleanQuantity(value, min) {
  if (!Number.isInteger(value) || value < min || value > MAX_QUANTITY) {
    throw new ApiError(400, `Miqdor ${min} dan ${MAX_QUANTITY} gacha butun son bo'lishi kerak`);
  }
  return value;
}

function cleanUsername(value) {
  const username = cleanText(value, 'Login', 32).toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    throw new ApiError(400, "Login 3–32 belgi bo'lsin: faqat lotin harf, raqam, _ . - belgilari");
  }
  return username;
}

function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD) {
    throw new ApiError(400, `Parol kamida ${MIN_PASSWORD} belgidan iborat bo'lsin`);
  }
  if (value.length > 200) throw new ApiError(400, "Parol 200 belgidan oshmasin");
  return value;
}

// Tovar nomini solishtirish uchun kalit (katta-kichik harf farqsiz).
const keyOf = (name) => name.toLowerCase();
const sha256Hex = (value) => crypto.createHash('sha256').update(value).digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex')); // login mavjudligini vaqt orqali bildirmaslik uchun

function inTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function logMovement(user, warehouseId, action, fields = {}) {
  db.prepare(`
    INSERT INTO movements (warehouse_id, user_id, user_name, action, row_name, item_name, delta, quantity_after, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    warehouseId,
    user.id,
    user.display_name,
    action,
    fields.row_name ?? null,
    fields.item_name ?? null,
    fields.delta ?? 0,
    fields.quantity_after ?? null,
    fields.note ?? null,
  );
}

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

function itemDetail(id) {
  const item = db.prepare(`
    SELECT i.id, i.row_id, i.name, i.quantity, r.warehouse_id, r.name AS row_name
    FROM items i JOIN shelf_rows r ON r.id = i.row_id
    WHERE i.id = ?
  `).get(id);
  if (!item) throw new ApiError(404, 'Tovar topilmadi');
  return item;
}

function requireAdmin(user) {
  if (user.role !== 'admin') throw new ApiError(403, "Bu amal faqat administrator uchun");
}

function publicUser(row) {
  return { id: row.id, username: row.username, display_name: row.display_name, role: row.role };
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

// ---------- Kirish: login, parol, sessiya ----------

const failedLogins = new Map(); // "ip|login" -> { count, first }

function loginKey(req, username) {
  return `${req.socket.remoteAddress}|${username}`;
}

function isLocked(key) {
  const entry = failedLogins.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > LOGIN_WINDOW_MS) {
    failedLogins.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILS;
}

function recordFailure(key) {
  const now = Date.now();
  const entry = failedLogins.get(key);
  if (!entry || now - entry.first > LOGIN_WINDOW_MS) failedLogins.set(key, { count: 1, first: now });
  else entry.count += 1;
}

function isSecureRequest(req) {
  return COOKIE_SECURE || req.headers['x-forwarded-proto'] === 'https';
}

function sessionCookie(req, token, maxAgeSeconds) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return cookies;
}

function currentToken(req) {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
}

function currentUser(req) {
  const token = currentToken(req);
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.active, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(sha256Hex(token));
  if (!row || !row.active || row.expires_at < Date.now()) return null;
  return publicUser(row);
}

function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const key = loginKey(req, username);
  if (isLocked(key)) {
    throw new ApiError(429, "Juda ko'p noto'g'ri urinish. 15 daqiqadan keyin qayta urining");
  }

  const user = username
    ? db.prepare('SELECT id, username, display_name, role, active, password_hash FROM users WHERE username = ?').get(username)
    : null;
  const passwordOk = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !user.active || !passwordOk) {
    recordFailure(key);
    throw new ApiError(401, "Login yoki parol noto'g'ri");
  }

  failedLogins.delete(key);
  purgeExpiredSessions();
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256Hex(token), user.id, Date.now() + SESSION_DAYS * 86400000);
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_DAYS * 86400));
  sendJson(res, 200, publicUser(user));
}

function handleLogout(req, res) {
  const token = currentToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
  sendJson(res, 200, { ok: true });
}

function handleSession(req, res) {
  sendJson(res, 200, { user: currentUser(req) });
}

// ---------- API ----------

// Har bir handler [status, javob] qaytaradi. ctx = { params, body, query, user }.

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
    SELECT i.id, i.row_id, i.name, i.quantity, i.updated_at, u.display_name AS updated_by_name
    FROM items i
    JOIN shelf_rows r ON r.id = i.row_id
    LEFT JOIN users u ON u.id = i.updated_by
    WHERE r.warehouse_id = ?
    ORDER BY i.name_key
  `).all(id);

  const byRow = new Map(
    rows.map((row) => [row.id, { id: row.id, name: row.name, items: [], total: 0 }])
  );
  for (const item of items) {
    const row = byRow.get(item.row_id);
    row.items.push({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      updated_at: item.updated_at,
      updated_by_name: item.updated_by_name,
    });
    row.total += item.quantity;
  }
  return [200, { warehouse, rows: [...byRow.values()] }];
}

function renameWarehouse({ params: [id], body, user }) {
  const warehouse = requireWarehouse(id);
  const name = cleanText(body.name, 'Sklad nomi');
  inTransaction(() => {
    db.prepare('UPDATE warehouses SET name = ? WHERE id = ?').run(name, id);
    logMovement(user, id, 'warehouse_rename', { note: `${warehouse.name} → ${name}` });
  });
  return [200, { ...warehouse, name }];
}

function getHistory({ params: [id], query, user: _user }) {
  requireWarehouse(id);
  const limit = Math.min(Math.max(Number(query.get('limit')) || 200, 1), 500);
  const userId = query.get('user');
  const filterUser = userId && /^\d+$/.test(userId) ? Number(userId) : null;
  const sql = `
    SELECT id, created_at, user_id, user_name, action, row_name, item_name, delta, quantity_after, note
    FROM movements
    WHERE warehouse_id = ? ${filterUser !== null ? 'AND user_id = ?' : ''}
    ORDER BY id DESC
    LIMIT ?
  `;
  const entries = filterUser !== null
    ? db.prepare(sql).all(id, filterUser, limit)
    : db.prepare(sql).all(id, limit);
  return [200, entries];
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

function createRow({ params: [id], body, user }) {
  requireWarehouse(id);
  const name = cleanText(body.name, 'Qator nomi');
  const row = inTransaction(() => {
    const result = db.prepare('INSERT INTO shelf_rows (warehouse_id, name) VALUES (?, ?)').run(id, name);
    logMovement(user, id, 'row_create', { row_name: name });
    return { id: Number(result.lastInsertRowid), warehouse_id: id, name };
  });
  return [201, row];
}

function renameRow({ params: [id], body, user }) {
  const row = requireRow(id);
  const name = cleanText(body.name, 'Qator nomi');
  inTransaction(() => {
    db.prepare('UPDATE shelf_rows SET name = ? WHERE id = ?').run(name, id);
    logMovement(user, row.warehouse_id, 'row_rename', { row_name: name, note: `${row.name} → ${name}` });
  });
  return [200, { ...row, name }];
}

function deleteRow({ params: [id], user }) {
  const row = requireRow(id);
  inTransaction(() => {
    const items = db.prepare('SELECT name, quantity FROM items WHERE row_id = ? ORDER BY name_key').all(id);
    for (const item of items) {
      logMovement(user, row.warehouse_id, 'item_delete', {
        row_name: row.name,
        item_name: item.name,
        delta: -item.quantity,
        quantity_after: 0,
        note: 'qator o\'chirilishi bilan',
      });
    }
    db.prepare('DELETE FROM shelf_rows WHERE id = ?').run(id); // tovarlar CASCADE bilan o'chadi
    logMovement(user, row.warehouse_id, 'row_delete', { row_name: row.name, note: `${items.length} tur tovar` });
  });
  return [200, { ok: true }];
}

function addItem({ params: [id], body, user }) {
  const row = requireRow(id);
  const name = cleanText(body.name, 'Tovar nomi');
  const quantity = body.quantity === undefined ? 0 : cleanQuantity(body.quantity, 0);
  const key = keyOf(name);

  const item = inTransaction(() => {
    const existing = db.prepare('SELECT id, name, quantity FROM items WHERE row_id = ? AND name_key = ?').get(row.id, key);
    let itemId;
    let quantityAfter;
    let itemName;
    if (existing) {
      // Bir qatorda shu nomli tovar bo'lsa, yangi yozuv emas, miqdori qo'shiladi.
      quantityAfter = existing.quantity + quantity;
      if (quantityAfter > MAX_QUANTITY) throw new ApiError(400, `Miqdor ${MAX_QUANTITY} dan oshmasin`);
      db.prepare(`UPDATE items SET quantity = ?, updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
        .run(quantityAfter, user.id, existing.id);
      itemId = existing.id;
      itemName = existing.name;
    } else {
      const result = db.prepare(`
        INSERT INTO items (row_id, name, name_key, quantity, updated_by) VALUES (?, ?, ?, ?, ?)
      `).run(row.id, name, key, quantity, user.id);
      itemId = Number(result.lastInsertRowid);
      quantityAfter = quantity;
      itemName = name;
    }
    logMovement(user, row.warehouse_id, 'item_add', {
      row_name: row.name,
      item_name: itemName,
      delta: quantity,
      quantity_after: quantityAfter,
    });
    return { id: itemId, row_id: row.id, name: itemName, quantity: quantityAfter };
  });
  return [201, item];
}

function adjustItem({ params: [id], body, user }) {
  const item = itemDetail(id);
  const delta = body.delta;
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_QUANTITY) {
    throw new ApiError(400, "Miqdor noto'g'ri");
  }
  return inTransaction(() => {
    // Qoldiq manfiy bo'lib qolmasligi uchun shart bazaning o'zida tekshiriladi.
    const result = db.prepare(`
      UPDATE items SET quantity = quantity + ?, updated_at = datetime('now'), updated_by = ?
      WHERE id = ? AND quantity + ? >= 0
    `).run(delta, user.id, id, delta);
    if (result.changes === 0) {
      throw new ApiError(409, `Omborda yetarli emas: hozir ${item.quantity} ta bor`);
    }
    const after = itemDetail(id);
    logMovement(user, item.warehouse_id, delta > 0 ? 'item_in' : 'item_out', {
      row_name: item.row_name,
      item_name: item.name,
      delta,
      quantity_after: after.quantity,
    });
    return [200, { id: after.id, row_id: after.row_id, name: after.name, quantity: after.quantity }];
  });
}

function deleteItem({ params: [id], user }) {
  const item = itemDetail(id);
  inTransaction(() => {
    db.prepare('DELETE FROM items WHERE id = ?').run(id);
    logMovement(user, item.warehouse_id, 'item_delete', {
      row_name: item.row_name,
      item_name: item.name,
      delta: -item.quantity,
      quantity_after: 0,
    });
  });
  return [200, { ok: true }];
}

// Foydalanuvchilar

function listUserNames() {
  const users = db.prepare(
    'SELECT id, display_name FROM users WHERE active = 1 ORDER BY display_name COLLATE NOCASE'
  ).all();
  return [200, users];
}

function listUsers({ user }) {
  requireAdmin(user);
  const users = db.prepare(`
    SELECT id, username, display_name, role, active, created_at FROM users
    ORDER BY active DESC, display_name COLLATE NOCASE
  `).all();
  return [200, users];
}

function createUser({ body, user }) {
  requireAdmin(user);
  const username = cleanUsername(body.username);
  const displayName = cleanText(body.display_name || username, 'Ism');
  const password = cleanPassword(body.password);
  const role = body.role === 'admin' ? 'admin' : 'user';
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) throw new ApiError(409, 'Bunday login allaqachon bor');
  const result = db.prepare(
    'INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)'
  ).run(username, displayName, hashPassword(password), role);
  return [201, { id: Number(result.lastInsertRowid), username, display_name: displayName, role, active: 1 }];
}

function updateUser({ params: [id], body, user }) {
  requireAdmin(user);
  const target = db.prepare('SELECT id, username, display_name, role, active FROM users WHERE id = ?').get(id);
  if (!target) throw new ApiError(404, 'Foydalanuvchi topilmadi');

  const next = {
    display_name: body.display_name !== undefined ? cleanText(body.display_name, 'Ism') : target.display_name,
    role: body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'user') : target.role,
    active: body.active !== undefined ? (body.active ? 1 : 0) : target.active,
  };
  if (target.id === user.id && (next.role !== 'admin' || !next.active)) {
    throw new ApiError(400, "O'zingizning administrator huquqingizni yoki faolligingizni o'zgartira olmaysiz");
  }
  const adminsLeft = db.prepare(
    `SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?`
  ).get(id).n + (next.role === 'admin' && next.active ? 1 : 0);
  if (adminsLeft === 0) throw new ApiError(400, "Kamida bitta faol administrator qolishi kerak");

  inTransaction(() => {
    db.prepare('UPDATE users SET display_name = ?, role = ?, active = ? WHERE id = ?')
      .run(next.display_name, next.role, next.active, id);
    if (body.password !== undefined) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(cleanPassword(body.password)), id);
    }
    if (!next.active || body.password !== undefined) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  });
  return [200, { id, username: target.username, ...next }];
}

function changeOwnPassword({ body, user }, req) {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
  if (!row || !verifyPassword(typeof body.current === 'string' ? body.current : '', row.password_hash)) {
    throw new ApiError(400, "Joriy parol noto'g'ri");
  }
  const password = cleanPassword(body.password);
  const keep = sha256Hex(currentToken(req));
  inTransaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, keep);
  });
  return [200, { ok: true }];
}

const ROUTES = [
  ['GET', /^\/api\/warehouses$/, listWarehouses],
  ['GET', /^\/api\/warehouses\/(\d+)$/, getWarehouse],
  ['PATCH', /^\/api\/warehouses\/(\d+)$/, renameWarehouse],
  ['GET', /^\/api\/warehouses\/(\d+)\/search$/, searchWarehouse],
  ['GET', /^\/api\/warehouses\/(\d+)\/history$/, getHistory],
  ['POST', /^\/api\/warehouses\/(\d+)\/rows$/, createRow],
  ['PATCH', /^\/api\/rows\/(\d+)$/, renameRow],
  ['DELETE', /^\/api\/rows\/(\d+)$/, deleteRow],
  ['POST', /^\/api\/rows\/(\d+)\/items$/, addItem],
  ['POST', /^\/api\/items\/(\d+)\/adjust$/, adjustItem],
  ['DELETE', /^\/api\/items\/(\d+)$/, deleteItem],
  ['GET', /^\/api\/users\/names$/, listUserNames],
  ['GET', /^\/api\/users$/, listUsers],
  ['POST', /^\/api\/users$/, createUser],
  ['PATCH', /^\/api\/users\/(\d+)$/, updateUser],
  ['POST', /^\/api\/me\/password$/, (ctx) => changeOwnPassword(ctx, ctx.req)],
];

async function handleApi(req, res, url, user) {
  const route = ROUTES.find(([method, pattern]) => method === req.method && pattern.test(url.pathname));
  if (!route) throw new ApiError(404, 'Manzil topilmadi');

  const match = url.pathname.match(route[1]);
  const body = req.method === 'POST' || req.method === 'PATCH' ? await readJson(req) : {};
  const [status, payload] = route[2]({
    params: match.slice(1).map(Number),
    body,
    query: url.searchParams,
    user,
    req,
  });
  sendJson(res, status, payload);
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

    const user = currentUser(req);
    const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith('/icons/');
    if (!isPublic && !user) {
      if (pathname.startsWith('/api/')) return sendJson(res, 401, { error: 'Avval tizimga kiring' });
      res.writeHead(302, { Location: '/login.html' });
      return res.end();
    }

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, url, user);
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

// Birinchi ishga tushirishda administrator yaratiladi.
if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
  const generated = !ADMIN_PASSWORD;
  const password = ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.prepare("INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, 'admin')")
    .run(ADMIN_USERNAME, 'Admin', hashPassword(cleanPassword(password)));
  if (generated) {
    console.warn(`ADMIN_PASSWORD berilmagan. "${ADMIN_USERNAME}" uchun vaqtinchalik parol: ${password}`);
    console.warn("Shu parol bilan kiring va darhol o'zgartiring.");
  }
}

server.listen(PORT, HOST, () => {
  console.log(`ANSEL Skladi ishga tushdi: http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
