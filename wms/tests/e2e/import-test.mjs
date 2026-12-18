// TEST ONLY. Runs scripts/import-artifact-backup.mjs against a fresh database through the test gateway.
// Covers: plan (dry run), code and unit mapping, 200-line chunks, stock in the ledger, repeat safety, --resume guard.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startGateway } from './gateway.mjs';
import { createTestDb, dropTestDb, TEST_USERS } from './setup-db.mjs';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const wmsRoot = path.resolve(here, '..', '..');
const appDir = path.join(wmsRoot, 'app');
const script = path.join(wmsRoot, 'scripts', 'import-artifact-backup.mjs');
const work = path.join(here, '.shots');
mkdirSync(work, { recursive: true });

// Shaped like the artifact export. Odd cases: a Cyrillic code, a duplicate code, a unit that is not in the list,
// a zero quantity, an item without a shelf, and 205 items with stock (two opening documents: 200 + 9 lines).
function sampleBackup() {
  const warehouses = [{ id: 'w1', name: 'Sklad 1' }, { id: 'w2', name: 'Sklad №2 (Chilonzor)' }];
  const rows = [
    { id: 'r1', warehouseId: 'w1', name: 'A-rafi' },
    { id: 'r2', warehouseId: 'w1', name: 'a rafi' },
    { id: 'r3', warehouseId: 'w2', name: 'Ombor' },
  ];
  const base = { minQty: 2, costPrice: 50000, salePrice: 70000, note: '', photo: '' };
  const items = [
    { ...base, id: 'i1', warehouseId: 'w1', rowId: 'r1', name: 'Stul', code: '', unit: 'dona', qty: 10 },
    { ...base, id: 'i2', warehouseId: 'w1', rowId: 'r1', name: 'Stol', code: 'st-01', unit: 'шт', qty: 3.5 },
    { ...base, id: 'i3', warehouseId: 'w1', rowId: 'r2', name: 'Gilam', code: 'st-01', unit: 'kv.m', qty: 12.25 },
    { ...base, id: 'i4', warehouseId: 'w2', rowId: 'r3', name: "Bo'yoq", code: 'Бўёқ', unit: 'litr', qty: 0 },
    { ...base, id: 'i5', warehouseId: 'w2', rowId: null, name: 'Noma’lum joy', code: 'x1', unit: 'xyz', qty: 4 },
  ];
  for (let n = 0; n < 205; n++) {
    items.push({ ...base, id: `b${n}`, warehouseId: 'w1', rowId: 'r1', name: `Tovar ${n}`, code: `BULK-${n}`,
      unit: 'dona', qty: 1 + (n % 7) });
  }
  return { app: 'ANSEL UZ', exportedAt: new Date().toISOString(), by: 'test',
    collections: { warehouses, rows, items, log: [{ id: 'l1' }, { id: 'l2' }] } };
}

const expectedStock = () => {
  let sum = 10 + 3.5 + 12.25 + 4;
  for (let n = 0; n < 205; n++) sum += 1 + (n % 7);
  return Math.round(sum * 1000) / 1000;
};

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

async function importer(args, env) {
  try {
    const r = await run('node', [script, ...args], { env: { ...process.env, ...env } });
    return { code: 0, out: r.stdout + r.stderr };
  } catch (e) {
    return { code: e.code, out: (e.stdout || '') + (e.stderr || '') };
  }
}

async function main() {
  const backupFile = path.join(work, 'import-sample.json');
  writeFileSync(backupFile, JSON.stringify(sampleBackup()));
  const { name, dbConfig } = await createTestDb(wmsRoot);
  const db = new pg.Pool({ ...dbConfig, max: 2 });
  const admin = TEST_USERS.find((u) => u.role === 'admin');
  let gw;
  try {
    gw = await startGateway({ dbConfig, appDir, headersFile: path.join(appDir, '_headers'), users: TEST_USERS });
    const env = { WMS_URL: gw.url, WMS_ANON_KEY: gw.anonKey, WMS_EMAIL: admin.email, WMS_PASSWORD: admin.password };

    await check('dry run prints the plan without any server', async () => {
      const r = await importer([backupFile, '--dry-run'], { WMS_URL: '', WMS_ANON_KEY: '', WMS_EMAIL: '', WMS_PASSWORD: '' });
      expect(r.code === 0, `exit ${r.code}: ${r.out}`);
      expect(/products: 210/.test(r.out) && /opening lines: 209 \(documents: 2\)/.test(r.out), r.out);
      expect(/photos not imported: 0; old activity-log entries not imported: 2/.test(r.out), r.out);
    });

    await check('a file that is not an ANSEL UZ backup is refused', async () => {
      const bad = path.join(work, 'not-backup.json');
      writeFileSync(bad, JSON.stringify({ hello: 1 }));
      const r = await importer([bad, '--dry-run']);
      expect(r.code !== 0 && /not an ANSEL UZ backup/.test(r.out), r.out);
    });

    await check('import into the empty system succeeds and reports the counts', async () => {
      const r = await importer([backupFile], env);
      expect(r.code === 0, `exit ${r.code}: ${r.out}`);
      expect(/products created: 210/.test(r.out), r.out);
      expect(/opening documents posted: 2, already present \(skipped\): 0/.test(r.out), r.out);
      expect(/stock integrity mismatches: 0/.test(r.out), r.out);
    });

    await check('warehouses, shelves and codes are made valid and unique', async () => {
      const wh = (await db.query('select code from warehouses order by code')).rows.map((r) => r.code);
      // SKLAD-1 and SKLAD-2 come from migration 0008 (the starting warehouses); the import attaches to SKLAD-1
      // instead of creating a copy, and adds the Chilonzor warehouse.
      expect(JSON.stringify(wh) === JSON.stringify(['SKLAD-1', 'SKLAD-2', 'SKLAD-2-CHILONZOR']), `warehouses ${wh}`);
      const loc = (await db.query(`select w.code as wh, l.code from locations l join warehouses w on w.id = l.warehouse_id
        order by w.code, l.code`)).rows.map((r) => `${r.wh}/${r.code}`);
      expect(JSON.stringify(loc) === JSON.stringify(['SKLAD-1/A-RAFI', 'SKLAD-1/A-RAFI-2', 'SKLAD-2-CHILONZOR/IMPORT', 'SKLAD-2-CHILONZOR/OMBOR']),
        `locations ${loc}`);
    });

    await check('product codes: old code kept when valid, IMP-n for invalid, duplicates suffixed, units mapped', async () => {
      const q = async (sku) => (await db.query('select * from products where sku = $1', [sku])).rows[0];
      const stul = await q('IMP-1');
      expect(stul && stul.unit_code === 'dona' && Number(stul.sale_price) === 70000, 'IMP-1 (Stul) wrong');
      const stol = await q('ST-01');
      expect(stol && stol.unit_code === 'dona', 'ST-01 unit шт should map to dona');
      const gilam = await q('ST-01-2');
      expect(gilam && gilam.unit_code === 'm2' && /Asl kod: st-01/.test(gilam.description), `ST-01-2: ${JSON.stringify(gilam)}`);
      const boyoq = await q('IMP-4');
      expect(boyoq && boyoq.unit_code === 'litr', 'IMP-4 (Cyrillic code) missing');
      const x1 = await q('X1');
      expect(x1 && x1.unit_code === 'boshqa' && /Asl birlik: xyz/.test(x1.description), 'unknown unit not mapped to boshqa');
    });

    await check('stock is in the ledger per location, zero quantities create no lines', async () => {
      const bal = async (sku, loc) => Number((await db.query(
        `select coalesce(sum(b.qty),0) q from stock_balances b join products p on p.id=b.product_id
          join locations l on l.id=b.location_id where p.sku=$1 and l.code=$2`, [sku, loc])).rows[0].q);
      expect(await bal('IMP-1', 'A-RAFI') === 10, 'IMP-1 stock');
      expect(await bal('ST-01-2', 'A-RAFI-2') === 12.25, 'ST-01-2 stock');
      expect(await bal('X1', 'IMPORT') === 4, 'X1 stock on IMPORT shelf');
      const zero = await db.query("select count(*)::int n from stock_balances b join products p on p.id=b.product_id where p.sku='IMP-4'");
      expect(zero.rows[0].n === 0, 'zero-quantity item should have no balance row');
      const total = Number((await db.query('select coalesce(sum(qty),0) q from stock_balances')).rows[0].q);
      expect(total === expectedStock(), `total ${total}, expected ${expectedStock()}`);
    });

    await check('opening stock is posted as two documents of at most 200 lines each', async () => {
      const d = await db.query(`select count(*)::int n from stock_documents where reference = 'ARTIFACT-IMPORT' and doc_type = 'adjustment'`);
      expect(d.rows[0].n === 2, `documents: ${d.rows[0].n}`);
      const lines = await db.query(`select d.id, count(t.id)::int n from stock_documents d join stock_transactions t on t.document_id = d.id
        where d.reference = 'ARTIFACT-IMPORT' group by d.id order by n desc`);
      expect(lines.rows.map((r) => r.n).join(',') === '200,9', `lines per document: ${lines.rows.map((r) => r.n)}`);
    });

    await check('repeat run with --resume posts nothing new (duplicates are recognised)', async () => {
      const before = Number((await db.query('select coalesce(sum(qty),0) q from stock_balances')).rows[0].q);
      const r = await importer([backupFile, '--resume'], env);
      expect(r.code === 0, `exit ${r.code}: ${r.out}`);
      expect(/opening documents posted: 0, already present \(skipped\): 2/.test(r.out), r.out);
      const after = Number((await db.query('select coalesce(sum(qty),0) q from stock_balances')).rows[0].q);
      expect(before === after, `stock changed from ${before} to ${after}`);
    });

    await check('a run without --resume refuses to import into a system that already has data', async () => {
      const r = await importer([backupFile], env);
      expect(r.code !== 0 && /already has products or stock documents/.test(r.out), `exit ${r.code}: ${r.out}`);
    });

    await check('a wrong password is refused and nothing is imported', async () => {
      const r = await importer([backupFile], { ...env, WMS_PASSWORD: 'wrong' });
      expect(r.code !== 0 && /Import stopped/.test(r.out), `exit ${r.code}: ${r.out}`);
    });
  } finally {
    if (gw) await gw.close();
    await db.end();
    await dropTestDb(name);
  }
  console.log(failures ? `\n${failures} import check(s) failed` : '\nall import checks passed');
  process.exitCode = failures ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
