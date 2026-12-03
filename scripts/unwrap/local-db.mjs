import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = new URL('../../supabase/migrations/20261201013312_unwrap_game.sql', import.meta.url);
export const timerMigration = new URL('../../supabase/migrations/20261201140109_unwrap_elapsed_time.sql', import.meta.url);
const adminNamesMigration = new URL('../../supabase/migrations/20261201165800_unwrap_admin_hidden_names.sql', import.meta.url);
const fullNamesMigration = new URL('../../supabase/migrations/20261203010526_unwrap_full_board_names.sql', import.meta.url);

export async function createDatabase(directory, { timers = true } = {}) {
  const db = new PGlite(directory);
  try {
    await db.exec(`
      create schema if not exists api;
      create schema if not exists auth;
      create schema if not exists storage;
      create table if not exists auth.users (id uuid primary key);
      alter table auth.users add column if not exists email text;
      alter table auth.users add column if not exists email_confirmed_at timestamptz;
      create table if not exists auth.identities (
        id uuid primary key, user_id uuid references auth.users, provider text,
        identity_data jsonb, updated_at timestamptz
      );
      create table if not exists storage.buckets (id text primary key, name text, public boolean);
      create table if not exists storage.objects (bucket_id text, name text);
      alter table storage.objects enable row level security;
      do $$ begin
        if not exists (select from pg_roles where rolname = 'anon') then
          create role anon;
          create role authenticated;
          create role service_role bypassrls;
          grant usage on schema api to service_role, authenticated;
        end if;
      end $$;
    `);
    const [{ installed }] = (await db.query("select to_regclass('unwrap_private.puzzles') is not null as installed")).rows;
    if (!installed) await db.exec(await readFile(migration, 'utf8'));
    if (timers) {
      const [{ installed }] = (await db.query(`
        select exists (
          select 1 from information_schema.columns
          where table_schema='unwrap_private' and table_name='plays' and column_name='started_at'
        ) as installed
      `)).rows;
      if (!installed) await db.exec(await readFile(timerMigration, 'utf8'));
      const [{ installed: fullNamesInstalled }] = (await db.query(
        "select to_regprocedure('unwrap_private.google_board_name(uuid)') is not null as installed"
      )).rows;
      if (!fullNamesInstalled) {
        await db.exec(await readFile(adminNamesMigration, 'utf8'));
        await db.exec(await readFile(fullNamesMigration, 'utf8'));
      }
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

export async function seedPuzzle(db, { id, schoolDate, normalizedAnswer, cropKeys }) {
  await db.query(`
    insert into unwrap_private.puzzles (id, school_date, answer, crop_keys) values ($1, $2, $3, $4)
    on conflict (school_date) do update set answer = excluded.answer, crop_keys = excluded.crop_keys
  `, [id, schoolDate, normalizedAnswer, cropKeys]);
}

const args = ['p_user', 'p_first_name', 'p_full_board', 'p_action', 'p_round', 'p_hidden', 'p_count', 'p_request', 'p_guess'];
export function executeGame(db, params) {
  return db.query('select api.unwrap_game($1, $2, $3, $4, $5, $6, $7, $8, $9) as state',
    args.map((name) => params[name])).then(({ rows }) => rows[0].state);
}

export async function setScheduleTime(db, timestamp) {
  await db.exec(`
    create or replace function unwrap_private.schedule_time() returns timestamptz
    language sql volatile set search_path = '' as $$ select '${new Date(timestamp).toISOString()}'::timestamptz $$;
  `);
}
