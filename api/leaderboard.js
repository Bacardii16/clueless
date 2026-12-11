// Friends leaderboard: every ticked player's all-time points and daily streak, from every phone.
import { q } from "../lib/db.js";
import { route, caller } from "../lib/http.js";

export default route(["GET"], async (req) => {
  await caller(req);
  const rows = await q(
    `SELECT path, nick, score, played, wins, streak_n, streak_last
       FROM docs
      WHERE coll = 'users' AND path LIKE 'data/users/group/p\\_%'
      ORDER BY score DESC NULLS LAST, updated DESC LIMIT 100`,
    []
  );
  return {
    rows: rows.map((r) => ({
      player: r.path.slice("data/users/group/p_".length),
      nick: r.nick || "Player",
      score: r.score || 0, played: r.played || 0, wins: r.wins || 0,
      streak: r.streak_n || 0, streakLast: r.streak_last || null,
    })),
  };
});
