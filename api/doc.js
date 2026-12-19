// Read or save one document.
// data/users/group/p_<player>: a profile's progress. Readable and writable only by phones that unlocked it with its PIN.
// data/users/<phone>/<name>:   things that belong to one phone (the default "Me" player).
// deepcut/<phone>:             Deep Cut answers from that phone. Everyone can read them, only that phone writes.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";
import { holds, migrate } from "../lib/profiles.js";

const USER = /^data\/users\/([A-Za-z0-9_-]{5,64})\/([a-z0-9_]{1,40})$/;
const DEEP = /^deepcut\/([A-Za-z0-9_-]{6,64})$/;
const MAX = 900_000;

async function rule(path, me, write) {
  let m = USER.exec(path);
  if (m) {
    if (m[1] === "group") {
      // A profile's progress: only phones that unlocked that profile with its PIN.
      const pm = /^p_([a-z0-9]{1,40})$/.exec(m[2]);
      if (!pm || !(await holds(me.id, pm[1]))) throw new HttpError(403, "Unlock this profile on this phone first");
    } else if (m[1] !== me.id) throw new HttpError(403, "That isn't yours");
    return { coll: "users" };
  }
  m = DEEP.exec(path);
  if (m) {
    if (write && m[1] !== me.id) throw new HttpError(403, "That isn't yours");
    return { coll: "deepcut" };
  }
  throw new HttpError(400, "Unknown path");
}

// Pull leaderboard numbers out of a saved progress doc so the board stays fast.
function summary(data) {
  let kv = {};
  try { kv = typeof data.kv === "string" ? JSON.parse(data.kv) : data.kv || {}; } catch {}
  const st = kv.stats || {}, ds = kv.dstreak || {};
  const int = (v) => (Number.isFinite(+v) ? Math.max(0, Math.min(2e9, Math.round(+v))) : 0);
  return {
    nick: String(data.nick || "").slice(0, 24) || null,
    score: int(st.score), played: int(st.played), wins: int(st.wins),
    streak_n: int(ds.n), streak_last: ds.last ? String(ds.last).slice(0, 10) : null,
  };
}

export default route(["GET", "PUT"], async (req) => {
  const me = await caller(req);
  const path = String((req.method === "GET" ? req.query.path : body(req).path) || "");

  if (req.method === "GET") {
    await migrate();
    await rule(path, me, false);
    const row = (await q("SELECT data FROM docs WHERE path = $1", [path]))[0];
    return { exists: !!row, data: row ? row.data : null };
  }

  const data = body(req).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "Nothing to save");
  const json = JSON.stringify(data);
  if (json.length > MAX) throw new HttpError(413, "Too big to save");
  await migrate();
  const { coll } = await rule(path, me, true);

  if (coll === "deepcut") {
    const ids = Array.isArray(data.ids) ? data.ids.map(String).slice(0, 3000) : [];
    await q(
      `INSERT INTO docs (path, coll, owner, data, ids, updated) VALUES ($1, 'deepcut', $2, $3::jsonb, $4, now())
       ON CONFLICT (path) DO UPDATE SET data = EXCLUDED.data, ids = EXCLUDED.ids, updated = now()`,
      [path, me.id, json, ids]
    );
  } else {
    const s = summary(data);
    await q(
      `INSERT INTO docs (path, coll, owner, data, nick, score, played, wins, streak_n, streak_last, updated)
       VALUES ($1, 'users', $2, $3::jsonb, $4, $5, $6, $7, $8, $9, now())
       ON CONFLICT (path) DO UPDATE SET data = EXCLUDED.data, nick = EXCLUDED.nick, score = EXCLUDED.score,
         played = EXCLUDED.played, wins = EXCLUDED.wins, streak_n = EXCLUDED.streak_n,
         streak_last = EXCLUDED.streak_last, updated = now()`,
      [path, me.id, json, s.nick, s.score, s.played, s.wins, s.streak_n, s.streak_last]
    );
  }
  return { ok: true };
});
