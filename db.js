import pg from 'pg';
import crypto from 'node:crypto';
// Keep dates as YYYY-MM-DD strings and numerics as numbers.
pg.types.setTypeParser(1082, v => v);
pg.types.setTypeParser(1700, Number);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
pool.on('error', e => console.error('Database connection dropped:', e.message));
export const q = async (sql, args) => (await pool.query(sql, args)).rows;

export async function migrate() {
  await pool.query(`
    create table if not exists settings (key text primary key, value jsonb not null);
    create table if not exists weights (
      date date primary key, lb numeric(5,1) not null, body_fat numeric(4,1),
      source text not null, updated_at timestamptz not null default now());
    create table if not exists sessions (
      id uuid primary key, date date not null, name text not null, sets jsonb not null);
    create table if not exists checkins (date date primary key, food text not null, protein boolean not null default false);
    create table if not exists activities (
      id bigint primary key, date date not null, name text, type text not null,
      duration_s integer, distance_m integer, calories integer, avg_hr integer);
    create table if not exists daily (date date primary key, steps integer, resting_hr integer, sleep_s integer);
    create table if not exists goals (
      id uuid primary key, title text not null, target numeric, current numeric not null default 0,
      unit text not null default '', created_at timestamptz not null default now());
    alter table daily add column if not exists stress integer, add column if not exists battery_high integer,
      add column if not exists battery_low integer, add column if not exists burned integer, add column if not exists active_min integer;
    create table if not exists foods (
      id uuid primary key, date date not null, meal text not null, name text not null, serving text not null default '',
      qty numeric not null default 1, kcal numeric not null, protein numeric not null default 0, carbs numeric not null default 0,
      fat numeric not null default 0, created_at timestamptz not null default now());
    create index if not exists foods_date on foods (date);
    create table if not exists points (date date not null, kind text not null, pts integer not null, primary key (date, kind));
    create table if not exists redemptions (id uuid primary key, title text not null, cost integer not null, date date not null);
    create table if not exists push_subs (endpoint text primary key, sub jsonb not null);
  `);
  for (const k of ['session_secret', 'ingest_token'])
    await q('insert into settings values ($1,$2) on conflict do nothing',
      [k, JSON.stringify(crypto.randomBytes(24).toString('base64url'))]);
}
export async function getSetting(key) {
  return (await q('select value from settings where key=$1', [key]))[0]?.value;
}
export const setSetting = (key, value) =>
  q('insert into settings values ($1,$2) on conflict (key) do update set value=excluded.value', [key, JSON.stringify(value)]);
