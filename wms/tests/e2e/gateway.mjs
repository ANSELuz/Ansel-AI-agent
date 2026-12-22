// TEST ONLY. A local stand-in for the Supabase HTTP layer (Auth + the PostgREST subset the app uses)
// on top of a local PostgreSQL database. Each request runs in one transaction with the caller's role
// and JWT claims set, the same way PostgREST does, so row level security, grants and the public.*
// functions are the real ones. It also serves the app's static files and applies app/_headers (CSP).
// It is not part of the app and must never be deployed.
import http from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import pg from 'pg';

export const JWT_SECRET = 'wms-e2e-only-secret-never-used-in-production';
const TABLES_AND_VIEWS = new Set([
  'profiles', 'warehouses', 'locations', 'units', 'categories', 'products', 'partners',
  'stock_balances', 'stock_documents', 'stock_transactions', 'activity_log',
  'v_stock', 'v_transactions', 'v_documents', 'product_photos', 'stock_snapshots',
  'exchange_rates', 'qr_tags', 'qr_tag_events',
]);
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike', like: 'like' };
const IDENT = /^[a-z_][a-z0-9_]*$/;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const now = () => Math.floor(Date.now() / 1000);
const b64u = (buf) => Buffer.from(buf).toString('base64url');

export function sign(payload, secret = JWT_SECRET) {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export function verify(token, secret = JWT_SECRET) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const expect = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  const got = Buffer.from(parts[2], 'base64url');
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (claims.exp && claims.exp < now()) return null;
  return claims;
}

function httpError(status, message) {
  const e = new Error(message);
  e.httpStatus = status;
  return e;
}

function parseHeaders(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s+([A-Za-z-]+):\s*(.+?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// users: [{ id, email, password, full_name }]. The rows must already exist in auth.users (see setup-db.mjs).
// overrideConfig: serve test settings at /js/config.js (default). Turn it off to test the app's own setup screen.
export async function startGateway({ dbConfig, appDir, headersFile, users, overrideConfig = true }) {
  const pool = new pg.Pool({ ...dbConfig, max: 8 });
  const refreshTokens = new Map();
  const securityHeaders = parseHeaders(readFileSync(headersFile, 'utf8'));
  const anonKey = sign({ role: 'anon', iss: 'wms-e2e', iat: now(), exp: now() + 10 * 365 * 86400 });
  let origin = '';

  const userObj = (u) => ({
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: u.full_name },
    created_at: new Date().toISOString(),
  });

  const session = (u) => {
    const t = now();
    const access = sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, iat: t, exp: t + 3600 });
    const refresh = randomUUID();
    refreshTokens.set(refresh, u.id);
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: t + 3600,
      refresh_token: refresh, user: userObj(u) };
  };

  const sendJson = (res, status, body) => {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
    res.end(data);
  };

  const readBody = async (req) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const text = Buffer.concat(chunks).toString('utf8');
    if (!text) return {};
    try { return JSON.parse(text); } catch { throw httpError(400, 'invalid JSON body'); }
  };

  const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

  function callerFrom(req) {
    const token = bearer(req) || req.headers.apikey || '';
    if (!token) return { role: 'anon', claims: { role: 'anon' } };
    const claims = verify(token);
    if (!claims) return { error: 'JWT expired or invalid' };
    if (claims.role === 'anon' || claims.role === 'authenticated') return { role: claims.role, claims };
    return { error: 'unsupported role' };
  }

  // One transaction per request, with the caller's role and claims, as PostgREST does it.
  async function inCaller(caller, work) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(caller.claims)]);
      await client.query(`set local role ${caller.role}`); // role is 'anon' or 'authenticated' only
      const out = await work(client);
      await client.query('commit');
      return out;
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  function buildSelect(rel, sp) {
    const params = [];
    const where = [];
    const order = [];
    let selectCols = '*';
    let limit = null;
    let offset = null;
    for (const [k, v] of sp) {
      if (k === 'select') {
        // select=* or a list of plain column names, as PostgREST takes them
        if (v === '*') continue;
        const cols = v.split(',').map((c) => c.trim());
        if (!cols.length || !cols.every((c) => IDENT.test(c))) throw httpError(400, `bad select ${v}`);
        selectCols = cols.map((c) => `"${c}"`).join(', ');
        continue;
      }
      if (k === 'order') {
        for (const part of v.split(',')) {
          const m = /^([a-z_][a-z0-9_]*)(?:\.(asc|desc))?$/.exec(part);
          if (!m) throw httpError(400, `bad order ${part}`);
          order.push(`"${m[1]}" ${m[2] || 'asc'}`);
        }
        continue;
      }
      if (k === 'limit' || k === 'offset') {
        if (!/^\d{1,6}$/.test(v)) throw httpError(400, `bad ${k}`);
        if (k === 'limit') limit = Number(v); else offset = Number(v);
        continue;
      }
      if (!IDENT.test(k)) throw httpError(400, `bad column ${k}`);
      const dot = v.indexOf('.');
      if (dot > 0 && v.slice(0, dot) === 'in') {
        // in.(a,b,c): a list of values, quoted the way supabase-js sends them. Used by the history product filter.
        const items = v.slice(dot + 1).replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
        if (!items.length || items.some((s) => s === '')) throw httpError(400, `bad list ${v}`);
        params.push(items);
        where.push(`"${k}" = any($${params.length})`);
        continue;
      }
      const op = dot > 0 ? OPS[v.slice(0, dot)] : undefined;
      if (!op) throw httpError(400, `unsupported filter ${v}`);
      params.push(v.slice(dot + 1));
      where.push(`"${k}" ${op} $${params.length}`);
    }
    const sql = `select coalesce(json_agg(t), '[]'::json) as data from (select ${selectCols} from public."${rel}"`
      + (where.length ? ` where ${where.join(' and ')}` : '')
      + (order.length ? ` order by ${order.join(', ')}` : '')
      + (limit !== null ? ` limit ${limit}` : '')
      + (offset !== null ? ` offset ${offset}` : '')
      + ') t';
    return { sql, params };
  }

  async function rpc(caller, fn, body, res) {
    if (!IDENT.test(fn)) return sendJson(res, 404, { code: 'PGRST202', message: `Could not find the function ${fn}` });
    const meta = await pool.query(
      `select p.proretset, t.typname as rettype, pg_get_function_identity_arguments(p.oid) as args
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         join pg_type t on t.oid = p.prorettype
        where n.nspname = 'public' and p.proname = $1`, [fn]);
    if (!meta.rows.length) return sendJson(res, 404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
    const m = meta.rows[0];
    const parts = [];
    const params = [];
    for (const decl of m.args ? m.args.split(', ') : []) {
      const [name, ...typeParts] = decl.split(' ');
      if (!Object.prototype.hasOwnProperty.call(body, name)) continue;
      const v = body[name];
      let p;
      if (v === null || v === undefined) p = null;
      else if (typeof v === 'object') p = JSON.stringify(v);
      else p = String(v);
      params.push(p);
      parts.push(`${name} => $${params.length}::${typeParts.join(' ')}`);
    }
    const call = `public.${fn}(${parts.join(', ')})`;
    let sql;
    if (m.rettype === 'void') sql = `select ${call}`;
    else if (m.proretset) sql = `select coalesce(json_agg(t), '[]'::json) as data from ${call} t`;
    else sql = `select to_json(${call}) as data`;
    const result = await inCaller(caller, (c) => c.query(sql, params));
    if (m.rettype === 'void') { res.writeHead(204).end(); return; }
    return sendJson(res, 200, result.rows[0].data);
  }

  async function restHandler(req, res, url) {
    const caller = callerFrom(req);
    if (caller.error) return sendJson(res, 401, { code: 'PGRST301', message: caller.error });
    const name = url.pathname.slice('/rest/v1/'.length);
    if (req.method === 'GET' && TABLES_AND_VIEWS.has(name)) {
      const { sql, params } = buildSelect(name, url.searchParams);
      const result = await inCaller(caller, (c) => c.query(sql, params));
      return sendJson(res, 200, result.rows[0].data);
    }
    // HEAD with Prefer: count=exact is how the app counts rows; the count goes in Content-Range, as PostgREST does.
    if (req.method === 'HEAD' && TABLES_AND_VIEWS.has(name)) {
      const n = await inCaller(caller, (c) => c.query(`select count(*)::int as n from public.${name}`));
      res.writeHead(200, { 'Content-Range': `*/${n.rows[0].n}`, 'Content-Type': 'application/json' });
      return res.end();
    }
    if (req.method === 'POST' && name.startsWith('rpc/')) {
      return rpc(caller, name.slice(4), await readBody(req), res);
    }
    return sendJson(res, 404, { code: 'PGRST205', message: `Could not find the table public.${name}` });
  }

  async function authHandler(req, res, url) {
    if (req.method === 'POST' && url.pathname === '/auth/v1/token') {
      const body = await readBody(req);
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const email = String(body.email || '').trim().toLowerCase();
        const u = users.find((x) => x.email === email && x.password === body.password);
        if (!u) return sendJson(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        return sendJson(res, 200, session(u));
      }
      if (grant === 'refresh_token') {
        const id = refreshTokens.get(body.refresh_token);
        const u = users.find((x) => x.id === id);
        if (!u) return sendJson(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        refreshTokens.delete(body.refresh_token);
        return sendJson(res, 200, session(u));
      }
      return sendJson(res, 400, { code: 400, msg: 'unsupported grant_type' });
    }
    if (req.method === 'GET' && url.pathname === '/auth/v1/user') {
      const claims = verify(bearer(req));
      const u = claims && users.find((x) => x.id === claims.sub);
      if (!u) return sendJson(res, 401, { code: 401, msg: 'invalid JWT' });
      return sendJson(res, 200, userObj(u));
    }
    if (req.method === 'POST' && url.pathname === '/auth/v1/logout') { res.writeHead(204).end(); return; }
    return sendJson(res, 404, { code: 404, msg: 'not found' });
  }

  function serveStatic(res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(appDir, rel));
    if (file !== appDir && !file.startsWith(appDir + path.sep)) { res.writeHead(403).end('forbidden'); return; }
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { ...securityHeaders, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin || 'http://127.0.0.1');
      if (overrideConfig && url.pathname === '/js/config.js') {
        // Points the app at this gateway. Realtime is off: the gateway has no websocket.
        const cfg = { supabaseUrl: origin, supabaseAnonKey: anonKey, realtime: false };
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`export const CONFIG = ${JSON.stringify(cfg)};\n`);
        return;
      }
      if (url.pathname.startsWith('/auth/v1/')) return await authHandler(req, res, url);
      if (url.pathname.startsWith('/rest/v1/')) return await restHandler(req, res, url);
      return serveStatic(res, url);
    } catch (e) {
      if (e.httpStatus) return sendJson(res, e.httpStatus, { code: 'PGRST100', message: e.message, details: null, hint: null });
      if (e.severity || (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code))) {
        const status = e.code === '42501' ? 403 : /^(23505|23503)$/.test(e.code) ? 409 : 400;
        return sendJson(res, status, { code: e.code, message: e.message, details: e.detail || null, hint: e.hint || null });
      }
      return sendJson(res, 500, { code: 'XX000', message: String(e && e.message || e) });
    }
  });

  // Node closes an idle connection after 6 seconds, and Safari loses a POST sent at that moment. Real hosts wait for
  // minutes, so this server does too; what the app does with a lost request has a check of its own.
  server.keepAliveTimeout = 120000;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;

  return {
    url: origin,
    anonKey,
    pool,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    },
  };
}
