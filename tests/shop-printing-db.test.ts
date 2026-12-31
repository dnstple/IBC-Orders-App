import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { hashStationKey, newStationKey } from '@/lib/print-station';

/** Runs the real migration in an in-memory Postgres, with stand-ins for the tables it points at. */
let db: PGlite;
const key = newStationKey();
let station: string;
const order = '11111111-1111-1111-1111-111111111111';

const claim = async (k = key) => (await db.query<{ r: string }>('select print_station_claim($1, $2) r', [k, 'Munbyn'])).rows[0].r;
const add = async (extra = '') => (await db.query<{ id: string }>(
  `insert into print_jobs (station_id, kind, pdf_base64 ${extra ? ', created_at' : ''}) values ($1, 'test', E'JVBE\\nRg==' ${extra}) returning id`, [station])).rows[0].id;
const job = async (id: string) => (await db.query<{ status: string; pdf_base64: string | null; error: string | null }>('select * from print_jobs where id = $1', [id])).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create table staff_profiles (id uuid primary key); create table orders (id uuid primary key);
    create function is_active_staff() returns boolean language sql as 'select true';
    insert into orders values ('${order}');`);
  for (const m of ['0009_shop_printing', '0010_shop_printing_labels', '0012_automatic_slips', '0013_kitchen_tickets']) {
    await db.exec(readFileSync(`supabase/migrations/${m}.sql`, 'utf8'));
  }
});

beforeEach(async () => {
  await db.exec('delete from print_stations');
  station = (await db.query<{ id: string }>('insert into print_stations (name, key_hash) values ($1, $2) returning id', ['Shop Mac', hashStationKey(key)])).rows[0].id;
});

describe('shop printing database', () => {
  it('hands each job out once, oldest first, and notes the Mac is alive', async () => {
    const a = await add();
    await db.query(`update print_jobs set created_at = now() - interval '1 minute' where id = $1`, [a]);
    const b = await add();
    expect(await claim()).toBe(`${a}|JVBERg==`);
    expect(await claim()).toBe(`${b}|JVBERg==`);
    expect(await claim()).toBe('');
    const s = (await db.query<{ printer: string; last_seen_at: Date }>('select * from print_stations')).rows[0];
    expect(s.printer).toBe('Munbyn');
    expect(s.last_seen_at).toBeTruthy();
  });

  it('refuses a wrong or retired key', async () => {
    await expect(claim(newStationKey())).rejects.toThrow(/unknown print station/);
    await db.exec('update print_stations set revoked_at = now()');
    await expect(claim()).rejects.toThrow(/unknown print station/);
  });

  it('wipes the slip when it finishes and ignores a second report', async () => {
    const id = await add();
    await claim();
    await db.query('select print_station_finish($1, $2, $3)', [key, id, 'printed']);
    await db.query('select print_station_finish($1, $2, $3, $4)', [key, id, 'failed', 'late']);
    expect(await job(id)).toMatchObject({ status: 'printed', pdf_base64: null, error: null });
  });

  it('cancels old slips and never repeats one that stopped half-way', async () => {
    const old = await add(`, now() - interval '13 hours'`);
    expect(await claim()).toBe('');
    expect((await job(old)).status).toBe('expired');
    const half = await add();
    await claim();
    await db.query(`update print_jobs set claimed_at = now() - interval '6 minutes' where id = $1`, [half]);
    expect(await claim()).toBe('');
    expect((await job(half)).status).toBe('failed');
  });

  it('allows one waiting slip per order', async () => {
    const put = () => db.query(`insert into print_jobs (station_id, kind, order_id) values ($1, 'slip', $2)`, [station, order]);
    await put();
    await expect(put()).rejects.toThrow(/unique/);
  });

  it('allows one waiting label per order, alongside its slip', async () => {
    const put = (kind: string) => db.query(`insert into print_jobs (station_id, kind, order_id) values ($1, $2, $3)`, [station, kind, order]);
    await put('slip');
    await put('label');
    await expect(put('label')).rejects.toThrow(/unique/);
  });

  it('cancels and wipes anything waiting when the Mac is replaced or turned off', async () => {
    const id = await add();
    await db.exec('update print_stations set revoked_at = now()');
    expect(await job(id)).toMatchObject({ status: 'expired', pdf_base64: null });
  });

  it('lets the public key use only the two functions, and hides secrets from staff', async () => {
    const as = async (role: string, sql: string) => { await db.exec(`set role ${role}`); try { return await db.query(sql); } finally { await db.exec('reset role'); } };
    await expect(as('anon', 'select id from print_jobs')).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', 'select key_hash from print_stations')).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', 'select pdf_base64 from print_jobs')).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', `delete from print_jobs`)).rejects.toThrow(/permission denied/);
    expect((await as('authenticated', 'select id, name, printer, last_seen_at from print_stations')).rows).toHaveLength(1);
    expect((await as('anon', `select print_station_claim('${key}')`)).rows).toHaveLength(1);
  });
});
