// Friends leaderboard: every ticked player's all-time points, this week's points and daily streak, from every phone.
// Weeks run Monday to Sunday, India time. Each player's saved "season" entry says what their
// score was when the week started, so this week's points = score now - score at the start.
import { q } from "../lib/db.js";
import { route, caller } from "../lib/http.js";

export const weekNow = () => Math.floor((Math.floor((Date.now() + 19800000) / 864e5) + 3) / 7);

export default route(["GET"], async (req) => {
  await caller(req);
  const rows = await q(
    `SELECT path, nick, score, played, wins, streak_n, streak_last, data
       FROM docs
      WHERE coll = 'users' AND path LIKE 'data/users/group/p\\_%'
      ORDER BY score DESC NULLS LAST, updated DESC LIMIT 100`,
    []
  );
  const wk = weekNow();
  let champ = null;
  const out = rows.map((r) => {
    let kv = {};
    try { kv = typeof r.data.kv === "string" ? JSON.parse(r.data.kv) : r.data.kv || {}; } catch {}
    const se = kv.season || {}, score = r.score || 0;
    const week = se.wk === wk ? Math.max(0, score - (+se.base || 0)) : 0;
    const last = se.wk === wk ? +((se.hist || {})[wk - 1] || 0) : se.wk === wk - 1 ? Math.max(0, score - (+se.base || 0)) : 0;
    const player = r.path.slice("data/users/group/p_".length);
    if (last > 0 && (!champ || last > champ.pts)) champ = { player, nick: r.nick || "Player", pts: last };
    return { player, nick: r.nick || "Player", score, week, played: r.played || 0, wins: r.wins || 0,
      streak: r.streak_n || 0, streakLast: r.streak_last || null };
  });
  return { rows: out, week: wk, champ };
});
