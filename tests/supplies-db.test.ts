import { it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

it('the supplies migration runs, and staff can read but not write', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create table staff_profiles (id uuid primary key); create table shipping_labels (id int, status text);
    insert into shipping_labels values (1, 'failed');
    create function is_active_staff() returns boolean language sql as 'select true';`);
  const sql = readFileSync('supabase/migrations/0011_supplies_and_label_checks.sql', 'utf8');
  await db.exec(sql);
  await db.exec(`insert into supply_requests (kind, detail) values ('box', 'Cake box')`);
  await expect(db.exec(`insert into supply_requests (kind) values ('sweets')`)).rejects.toThrow();
  expect((await db.query<{ outcome_unknown: boolean }>('select outcome_unknown from shipping_labels')).rows[0].outcome_unknown).toBe(false);
  await db.exec('set role authenticated');
  expect((await db.query('select * from supply_requests')).rows).toHaveLength(1);
  await expect(db.exec(`insert into supply_requests (kind) values ('tape')`)).rejects.toThrow(/permission denied/);
  await expect(db.exec(`update supply_requests set status = 'done'`)).rejects.toThrow(/permission denied/);
});
