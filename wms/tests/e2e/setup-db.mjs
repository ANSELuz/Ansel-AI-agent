// TEST ONLY. Creates a fresh PostgreSQL database, applies the test auth shim and the migrations in order,
// and creates the test users. Connection settings come from PGHOST / PGPORT / PGUSER (defaults below).
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const BASE = {
  host: process.env.PGHOST || '/var/lib/wms-pg/sock',
  port: Number(process.env.PGPORT || 5544),
  user: process.env.PGUSER || 'postgres',
};

// Test-only passwords. The database never stores them: the gateway checks them, as an auth server would.
export const TEST_USERS = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'admin@test.local', password: 'Admin-test-2026!', full_name: 'Admin Test', role: 'admin', active: true },
  { id: '22222222-2222-4222-8222-222222222222', email: 'manager@test.local', password: 'Manager-test-2026!', full_name: 'Menejer Test', role: 'manager', active: true },
  { id: '33333333-3333-4333-8333-333333333333', email: 'operator@test.local', password: 'Operator-test-2026!', full_name: 'Operator Test', role: 'operator', active: true },
  { id: '44444444-4444-4444-8444-444444444444', email: 'viewer@test.local', password: 'Viewer-test-2026!', full_name: "Ko'ruvchi Test", role: 'viewer', active: true },
  { id: '55555555-5555-4555-8555-555555555555', email: 'pending@test.local', password: 'Pending-test-2026!', full_name: 'Pending Test', role: 'viewer', active: false },
];

export async function createTestDb(wmsRoot) {
  const name = `wms_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const admin = new pg.Client({ ...BASE, database: 'postgres' });
  await admin.connect();
  try {
    await admin.query(`create database "${name}"`);
  } finally {
    await admin.end();
  }

  const dbConfig = { ...BASE, database: name };
  const db = new pg.Client(dbConfig);
  await db.connect();
  try {
    const migrations = path.join(wmsRoot, 'supabase', 'migrations');
    const files = [
      path.join(wmsRoot, 'tests', 'sql', '00_supabase_shim.sql'),
      ...readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(migrations, f)),
    ];
    for (const f of files) await db.query(readFileSync(f, 'utf8'));

    // Same path a real project takes: sign-up creates an inactive viewer profile, an admin activates it.
    for (const u of TEST_USERS) {
      await db.query(
        'insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object(\'full_name\', $3::text))',
        [u.id, u.email, u.full_name]);
      await db.query(
        'update public.profiles set role = $2, active = $3, full_name = $4 where id = $1',
        [u.id, u.role, u.active, u.full_name]);
    }
  } finally {
    await db.end();
  }
  return { name, dbConfig };
}

export async function dropTestDb(name) {
  const admin = new pg.Client({ ...BASE, database: 'postgres' });
  await admin.connect();
  try {
    // The run has just closed its connections, and some may still be closing. Ending one of those from here throws an error
    // in the run, which then fails after all checks passed. So they get a second to go; only what is left is ended.
    for (let i = 0; i < 20; i++) {
      const open = await admin.query('select count(*)::int as n from pg_stat_activity where datname = $1', [name]);
      if (!open.rows[0].n) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await admin.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [name]);
    await admin.query(`drop database if exists "${name}"`);
  } finally {
    await admin.end();
  }
}
