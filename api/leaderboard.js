// Shared leaderboard: a group's (or your friends') all-time points, this week's points and daily streak, from every phone.
// Weeks run Monday to Sunday, India time. Each player's saved "season" entry says what their
// score was when the week started, so this week's points = score now - score at the start.
import { q } from "../lib/db.js";
import { route, caller, HttpError } from "../lib/http.js";
import { holds, migrate } from "../lib/profiles.js";

export const weekNow = () => Math.floor((Math.floor((Date.now() + 19800000) / 864e5) + 3) / 7);

// Only the people you may see: a group you're in, or you plus your friends.
export default route(["GET"], async (req) => {
  const me = await caller(req);
  await migrate();
  const pid = String(req.query.pid || ""), gid = String(req.query.gid || "friends");
  if (!(await holds(me.id, pid))) return { rows: [], week: weekNow(), champ: null };
  let ids;
  if (gid === "friends") ids = [pid].concat((await q(
    "SELECT CASE WHEN a = $1 THEN b ELSE a END AS id FROM friends WHERE (a = $1 OR b = $1) AND status = 'ok'", [pid])).map((r) => r.id));
  else {
    const mem = await q("SELECT profile_id AS id FROM group_members WHERE group_id = $1", [gid]);
    if (!mem.some((r) => r.id === pid)) throw new HttpError(403, "You're not in that group");
    ids = mem.map((r) => r.id);
  }
  const rows = await q(
    `SELECT p.id, p.name, d.score, d.played, d.wins, d.streak_n, d.streak_last, d.data
       FROM profiles p LEFT JOIN docs d ON d.path = 'data/users/group/p_' || p.id
      WHERE p.id = ANY($1::text[])
      ORDER BY d.score DESC NULLS LAST, p.name LIMIT 200`,
    [ids]
  );
  const wk = weekNow();
  let champ = null;
  const out = rows.map((r) => {
    let kv = {};
    const data = r.data || {};
    try { kv = typeof data.kv === "string" ? JSON.parse(data.kv) : data.kv || {}; } catch {}
    const se = kv.season || {}, score = r.score || 0;
    const week = se.wk === wk ? Math.max(0, score - (+se.base || 0)) : 0;
    const last = se.wk === wk ? +((se.hist || {})[wk - 1] || 0) : se.wk === wk - 1 ? Math.max(0, score - (+se.base || 0)) : 0;
    const player = r.id;
    if (last > 0 && (!champ || last > champ.pts)) champ = { player, nick: r.name, pts: last };
    return { player, nick: r.name, score, week, played: r.played || 0, wins: r.wins || 0,
      streak: r.streak_n || 0, streakLast: r.streak_last || null };
  });
  return { rows: out, week: wk, champ };
});
