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
  // Supabase also offers these tables through its public API. Row Level Security with no rules turns that off.
  `ALTER TABLE devices ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE sessions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE docs ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE shared ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY`,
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
