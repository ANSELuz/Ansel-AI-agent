// TEST ONLY. Backup and restore round trip with the real scripts (scripts/backup.sh and scripts/restore.sh).
// Data is written through the posting function as an admin (the same path the app uses), dumped, restored into an
// empty database, and compared. Also checks that a restore into a non-empty database and a tampered dump are refused.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, copyFileSync, appendFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createTestDb, dropTestDb, BASE, TEST_USERS } from './setup-db.mjs';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const wmsRoot = path.resolve(here, '..', '..');
const work = path.join(here, '.shots', 'backup-test');
mkdirSync(work, { recursive: true });

const uri = (dbName) => (BASE.host.startsWith('/')
  ? `postgresql://${BASE.user}@/${dbName}?host=${encodeURIComponent(BASE.host)}&port=${BASE.port}`
  : `postgresql://${BASE.user}@${BASE.host}:${BASE.port}/${dbName}`);

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      ${String(e.message).split('\n').slice(0, 6).join('\n      ')}`);
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

// Runs fn inside a transaction as the given user, the way PostgREST does for a signed-in request.
async function asUser(client, userId, fn) {
  await client.query('begin');
  try {
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    await client.query('set local role authenticated');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  }
}

async function script(name, args, dbUrl) {
  try {
    const r = await run(path.join(wmsRoot, 'scripts', name), args, {
      env: { ...process.env, DATABASE_URL: dbUrl }, cwd: wmsRoot });
    return { code: 0, out: r.stdout + r.stderr };
  } catch (e) {
    return { code: e.code, out: (e.stdout || '') + (e.stderr || '') };
  }
}

async function main() {
  const src = await createTestDb(wmsRoot);
  const dstName = `wms_bk_dst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const admin = new pg.Client({ ...BASE, database: 'postgres' });
  await admin.connect();
  await admin.query(`create database "${dstName}"`);
  await admin.end();

  const srcDb = new pg.Client(src.dbConfig);
  await srcDb.connect();
  const adminId = TEST_USERS.find((u) => u.role === 'admin').id;
  try {
    // Data through the functions only.
    const wh = (await asUser(srcDb, adminId, (c) => c.query(
      `select public.save_warehouse(null, null, '{"code":"S1","name":"Sklad 1","active":true}'::jsonb) as r`))).rows[0].r.id;
    const loc = (await asUser(srcDb, adminId, (c) => c.query(
      `select public.save_location(null, null, jsonb_build_object('warehouse_id', $1::text, 'code', 'A-1', 'name', '', 'active', true)) as r`, [wh]))).rows[0].r.id;
    const prod = (await asUser(srcDb, adminId, (c) => c.query(
      `select public.save_product(null, null, '{"sku":"BK-1","name":"Zaxira sinovi","unit_code":"dona","min_stock":1,"active":true}'::jsonb) as r`))).rows[0].r.id;
    await asUser(srcDb, adminId, (c) => c.query(
      `select public.post_stock_document('receipt', $1::uuid, jsonb_build_array(jsonb_build_object('product_id', $2::text, 'location_id', $3::text, 'qty', 7)), null, 'BK-1', '')`,
      [randomUUID(), prod, loc]));
    await asUser(srcDb, adminId, (c) => c.query(
      `select public.post_stock_document('adjustment', $1::uuid, jsonb_build_array(jsonb_build_object('product_id', $2::text, 'location_id', $3::text, 'qty', -2)), null, 'BK-2', 'Sinov tuzatishi')`,
      [randomUUID(), prod, loc]));

    // A folder of its own for this run: an older dump left in a shared folder would be picked up by mistake.
    const dumpDir = path.join(work, 'dumps', `run-${Date.now()}`);
    let dump;

    await check('backup.sh writes a dump with a checksum', async () => {
      const r = await script('backup.sh', [dumpDir], uri(src.name));
      expect(r.code === 0, `exit ${r.code}: ${r.out}`);
      dump = path.join(dumpDir, readdirSync(dumpDir).find((f) => f.endsWith('.dump')));
      expect(readdirSync(dumpDir).some((f) => f.endsWith('.dump.sha256')), 'no checksum file');
    });

    await check('restore.sh restores into an empty database; data and stock match the source', async () => {
      const r = await script('restore.sh', [dump], uri(dstName));
      expect(r.code === 0, `exit ${r.code}: ${r.out}`);
      expect(/mismatches between balances and ledger: 0/.test(r.out), r.out);
      const dst = new pg.Client({ ...BASE, database: dstName });
      await dst.connect();
      try {
        const counts = async (c) => {
          const q = async (sql) => Number((await c.query(sql)).rows[0].n);
          return {
            products: await q('select count(*)::int n from products'),
            warehouses: await q('select count(*)::int n from warehouses'),
            locations: await q('select count(*)::int n from locations'),
            documents: await q('select count(*)::int n from stock_documents'),
            transactions: await q('select count(*)::int n from stock_transactions'),
            profiles: await q('select count(*)::int n from profiles'),
            qty: Number((await c.query('select coalesce(sum(qty),0) q from stock_balances')).rows[0].q),
          };
        };
        const a = await counts(srcDb);
        const b = await counts(dst);
        expect(JSON.stringify(a) === JSON.stringify(b), `source ${JSON.stringify(a)} vs restored ${JSON.stringify(b)}`);
        expect(a.qty === 5 && a.documents === 2 && a.transactions === 2, `unexpected source state ${JSON.stringify(a)}`);
        const mismatch = await dst.query(`select count(*)::int n from (
          select 1 from stock_balances b full join (select product_id, location_id, sum(qty) s from stock_transactions group by 1,2) t
          using (product_id, location_id) where coalesce(b.qty,0) <> coalesce(t.s,0)) x`);
        expect(mismatch.rows[0].n === 0, 'restored balances differ from ledger');
        // The immutability triggers survive the restore.
        let blocked = false;
        try { await dst.query('update stock_transactions set qty = qty'); } catch (e) { blocked = /immutable_record|cannot|forbidden/i.test(e.message); }
        expect(blocked, 'ledger rows are editable after restore');
      } finally {
        await dst.end();
      }
    });

    await check('restore.sh refuses a non-empty target', async () => {
      const r = await script('restore.sh', [dump], uri(dstName));
      expect(r.code !== 0 && /refusing/.test(r.out), `exit ${r.code}: ${r.out}`);
    });

    await check('restore.sh refuses a dump whose checksum does not match', async () => {
      const tampered = path.join(work, 'tampered.dump');
      copyFileSync(dump, tampered);
      copyFileSync(`${dump}.sha256`, `${tampered}.sha256`);
      appendFileSync(tampered, 'x');
      const r = await script('restore.sh', [tampered], uri(dstName));
      expect(r.code !== 0 && /FAILED|no properly formatted/i.test(r.out + ' '), `exit ${r.code}: ${r.out}`);
    });
  } finally {
    await srcDb.end();
    await dropTestDb(src.name);
    const drop = new pg.Client({ ...BASE, database: 'postgres' });
    await drop.connect();
    await drop.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [dstName]);
    await drop.query(`drop database if exists "${dstName}"`);
    await drop.end();
  }
  console.log(failures ? `\n${failures} backup check(s) failed` : '\nall backup checks passed');
  process.exitCode = failures ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
