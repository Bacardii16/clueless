// Database connection (Supabase Postgres) + automatic table setup.
// Vercel's Supabase integration sets POSTGRES_URL for you. Tables are created on first use.
import pg from "pg";

let run = null;
let ready = null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS devices (
     id text PRIMARY KEY,
     created timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash text PRIMARY KEY,
     device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     created timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS docs (
     path text PRIMARY KEY,
     coll text NOT NULL,
     owner text NOT NULL,
     data jsonb NOT NULL,
     ids text[] NOT NULL DEFAULT '{}',
     nick text,
     score int,
     played int,
     wins int,
     streak_n int,
     streak_last text,
     updated timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS docs_coll ON docs (coll)`,
  `CREATE INDEX IF NOT EXISTS docs_ids ON docs USING gin (ids)`,
  `CREATE TABLE IF NOT EXISTS shared (
     id bigserial PRIMARY KEY,
     kind text NOT NULL,
     text text NOT NULL,
     owner text NOT NULL,
     owner_name text,
     created timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS shared_unique ON shared (kind, lower(text))`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
     device_id text NOT NULL,
     day date NOT NULL,
     n int NOT NULL DEFAULT 0,
     PRIMARY KEY (device_id, day)
   )`,
  `CREATE TABLE IF NOT EXISTS hunts (
    code text PRIMARY KEY, host text NOT NULL, settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'lobby', clat double precision, clng double precision,
    start_at timestamptz, run_at timestamptz, end_at timestamptz, winner text,
    fx jsonb NOT NULL DEFAULT '{}'::jsonb, round int NOT NULL DEFAULT 0, updated timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS hunt_players (
    code text NOT NULL, pid text NOT NULL, name text NOT NULL, av jsonb, role text NOT NULL DEFAULT 'hider',
    lat double precision, lng double precision, acc real, at timestamptz,
    plat double precision, plng double precision, pat timestamptz, pnext timestamptz, outz boolean NOT NULL DEFAULT false,
    caught_at timestamptz, caught_by text, fx jsonb NOT NULL DEFAULT '{}'::jsonb, seen timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (code, pid)
  )`,
  `CREATE TABLE IF NOT EXISTS hunt_items (
    code text NOT NULL, idx int NOT NULL, kind text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL,
    taken_by text, taken_at timestamptz, PRIMARY KEY (code, idx)
  )`,
  // Indoor mode: floor + spot instead of GPS.
  `ALTER TABLE hunt_players ADD COLUMN IF NOT EXISTS floor int`,
  `ALTER TABLE hunt_players ADD COLUMN IF NOT EXISTS area text`,
  `ALTER TABLE hunt_players ADD COLUMN IF NOT EXISTS fat timestamptz`,
  `ALTER TABLE hunt_players ADD COLUMN IF NOT EXISTS pfloor int`,
  `ALTER TABLE hunt_players ADD COLUMN IF NOT EXISTS parea text`,
  `ALTER TABLE hunt_items ADD COLUMN IF NOT EXISTS floor int`,
  `ALTER TABLE hunt_items ADD COLUMN IF NOT EXISTS area text`,
  `ALTER TABLE hunt_items ADD COLUMN IF NOT EXISTS word text`,
  `CREATE TABLE IF NOT EXISTS hunt_photos (
    code text NOT NULL, pid text NOT NULL, item int NOT NULL, img text NOT NULL, at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (code, pid, item)
  )`,
  `CREATE TABLE IF NOT EXISTS hunt_votes (
    code text NOT NULL, item int NOT NULL, voter text NOT NULL, pid text NOT NULL, PRIMARY KEY (code, item, voter)
  )`,
  `CREATE TABLE IF NOT EXISTS hunt_chat (
    id bigserial PRIMARY KEY, code text NOT NULL, pid text NOT NULL, name text NOT NULL, text text NOT NULL, at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS hunt_chat_code ON hunt_chat (code, id)`,
  // Pichkari Wars: each player's photo fingerprint (shirt colours + face/body numbers) and a small thumbnail.
  `CREATE TABLE IF NOT EXISTS hunt_sigs (
    code text NOT NULL, pid text NOT NULL, sig jsonb NOT NULL, thumb text, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (code, pid)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subs (
    id bigserial PRIMARY KEY, owner text NOT NULL, endpoint text NOT NULL UNIQUE, sub jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS push_subs_owner ON push_subs (owner)`,
  // v97 profiles: each player owns a profile with a PIN. Phones remember which profiles they unlocked.
  `CREATE TABLE IF NOT EXISTS profiles (
    id text PRIMARY KEY, name text NOT NULL, name_l text NOT NULL UNIQUE, pin_hash text, pin_salt text,
    email text, av jsonb NOT NULL DEFAULT '{}'::jsonb, photo text, fails int NOT NULL DEFAULT 0, lock_until timestamptz,
    created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS device_profiles (
    device_id text NOT NULL, profile_id text NOT NULL, added timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (device_id, profile_id)
  )`,
  `CREATE INDEX IF NOT EXISTS device_profiles_p ON device_profiles (profile_id)`,
  `CREATE TABLE IF NOT EXISTS pin_fails (
    device_id text NOT NULL, profile_id text NOT NULL, n int NOT NULL DEFAULT 0, until timestamptz, at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (device_id, profile_id)
  )`,
  `CREATE TABLE IF NOT EXISTS groups (
    id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL, owner text, created timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS group_members (
    group_id text NOT NULL, profile_id text NOT NULL, joined timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (group_id, profile_id)
  )`,
  `CREATE INDEX IF NOT EXISTS group_members_p ON group_members (profile_id)`,
  `CREATE TABLE IF NOT EXISTS friends (
    a text NOT NULL, b text NOT NULL, status text NOT NULL DEFAULT 'pending', by text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (a, b)
  )`,
  `CREATE INDEX IF NOT EXISTS friends_b ON friends (b)`,
  `CREATE TABLE IF NOT EXISTS email_codes (
    profile_id text PRIMARY KEY, code_hash text, expires timestamptz, tries int NOT NULL DEFAULT 0,
    sent_at timestamptz, day date, day_n int NOT NULL DEFAULT 0
  )`,
  // Air Hockey on two phones: a short-lived note that lets the phones find each other, then they talk directly.
  `CREATE TABLE IF NOT EXISTS duels (
    code text PRIMARY KEY, host text NOT NULL, host_name text, guest text, guest_name text, offer text NOT NULL, answer text,
    target int NOT NULL DEFAULT 7, at timestamptz NOT NULL DEFAULT now()
  )`,
  // Filmy Chain on two phones: the shared puzzle, how far each player is, and who finished first.
  `CREATE TABLE IF NOT EXISTS races (
    code text PRIMARY KEY, v text NOT NULL, host text NOT NULL, host_name text, guest text, guest_name text,
    round int NOT NULL DEFAULT 0, a int NOT NULL, b int NOT NULL, par int NOT NULL, start_at timestamptz,
    hn int NOT NULL DEFAULT 0, gn int NOT NULL DEFAULT 0, hseen timestamptz DEFAULT now(), gseen timestamptz DEFAULT now(),
    hleft boolean NOT NULL DEFAULT false, gleft boolean NOT NULL DEFAULT false, hready boolean NOT NULL DEFAULT false, gready boolean NOT NULL DEFAULT false,
    winner text, why text, win jsonb, at timestamptz NOT NULL DEFAULT now()
  )`,
  // Sea Battle, Carrom and Fake Facts on separate phones: one row per game code.
  `CREATE TABLE IF NOT EXISTS rooms (
    code text PRIMARY KEY, game text NOT NULL, st jsonb NOT NULL, ver int NOT NULL DEFAULT 1,
    seen jsonb NOT NULL DEFAULT '{}'::jsonb, at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS meta (k text PRIMARY KEY, v text)`,
  // Supabase also offers these tables through its public API. Row Level Security with no rules turns that off.
  `ALTER TABLE devices ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE sessions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE docs ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE shared ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunts ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_players ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_items ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_photos ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_votes ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_chat ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE push_subs ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE profiles ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE device_profiles ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE pin_fails ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE groups ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE group_members ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE friends ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE email_codes ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE meta ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE hunt_sigs ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE duels ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE races ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE rooms ENABLE ROW LEVEL SECURITY`,
];

function runner() {
  if (run) return run;
  if (globalThis.__CLUELESS_TEST_DB) {
    run = globalThis.__CLUELESS_TEST_DB; // local tests only
  } else {
    const url = process.env.POSTGRES_URL || process.env.DATABASE_URL;
    if (!url) {
      const e = new Error("Database not connected. Add Supabase in Vercel > Storage, then redeploy.");
      e.status = 503;
      throw e;
    }
    // Supabase's pooled URL (port 6543) carries extra settings in the query string; set SSL here instead.
    const u = new URL(url);
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    u.search = "";
    const pool = new pg.Pool({
      connectionString: u.toString(),
      ssl: local ? false : { rejectUnauthorized: false },
      max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000,
    });
    run = (text, params) => pool.query(text, params).then((r) => r.rows);
  }
  return run;
}

export async function q(text, params = []) {
  const r = runner();
  if (!ready) {
    ready = (async () => { for (const s of SCHEMA) await r(s, []); })();
    ready.catch(() => { ready = null; });
  }
  await ready;
  return r(text, params);
}
