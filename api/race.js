// Filmy Chain race: two phones, the same two movies, first to connect them wins.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";

const L = "ABCDEFGHJKMNPQRSTUVWXYZ", COUNTDOWN = 4500;
const name = (s) => String(s || "").replace(/[\u0000-\u001f<>"'`\\]/g, "").trim().slice(0, 20) || "Player";
const int = (x, lo, hi) => { x = Math.floor(Number(x)); if (!(x >= lo && x <= hi)) throw new HttpError(400, "That puzzle didn't load. Try again"); return x; };
const puzzle = (b) => { const p = [int(b.a, 0, 5000), int(b.b, 0, 5000), int(b.par, 1, 9)]; if (p[0] === p[1]) throw new HttpError(400, "That puzzle didn't load. Try again"); return p; };
const ms = (d) => (d ? new Date(d).getTime() : 0);

// What one player is allowed to see. The winning chain is only sent once the race is over.
function view(d, me) {
  const H = d.host === me, now = Date.now(), th = H ? "g" : "h", mi = H ? "h" : "g";
  return {
    now, code: d.code, round: d.round, startAt: ms(d.start_at) || null, a: d.a, b: d.b, par: d.par,
    winner: d.winner ? (d.winner === me ? "me" : "them") : null, why: d.why, win: d.winner ? d.win : null,
    me: { ready: d[mi + "ready"] },
    them: d.guest ? { name: H ? d.guest_name : d.host_name, n: d[th + "n"], left: d[th + "left"], ready: d[th + "ready"], off: now - ms(d[th + "seen"]) > 9000 } : null,
  };
}

export default route(["POST"], async (req) => {
  const me = (await caller(req)).id, b = body(req);
  if (b.action === "create") {
    const p = puzzle(b), v = String(b.v || "").slice(0, 20);
    await q("DELETE FROM races WHERE host=$1 OR at < now() - interval '2 hours'", [me]);
    for (let i = 0; i < 20; i++) {
      const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
      const r = await q("INSERT INTO races (code, v, host, host_name, a, b, par) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *", [c, v, me, name(b.name), ...p]);
      if (r[0]) return view(r[0], me);
    }
    throw new HttpError(503, "Couldn't make a race code, try again");
  }
  const code = String(b.code || "").toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) throw new HttpError(400, "Race codes are 4 letters");
  const get = async () => (await q("SELECT * FROM races WHERE code=$1 AND at > now() - interval '2 hours'", [code]))[0];
  let d = await get();
  if (!d) throw new HttpError(404, "No Filmy Chain race with that code");

  if (b.action === "join") {
    if (d.host === me) throw new HttpError(409, "That's your own race. Join from another phone");
    if (d.hleft) throw new HttpError(404, "That race has ended");
    if (String(b.v || "") !== d.v) throw new HttpError(409, "One phone has an older version. Refresh Clueless on both phones");
    const r = await q(`UPDATE races SET guest=$2, guest_name=$3, round=1, start_at=now() + $4 * interval '1 millisecond', gseen=now(), at=now()
      WHERE code=$1 AND guest IS NULL RETURNING *`, [code, me, name(b.name), COUNTDOWN]);
    if (!r[0]) throw new HttpError(409, "Someone already joined that race");
    return view(r[0], me);
  }

  const H = d.host === me;
  if (!H && d.guest !== me) throw new HttpError(403, "You're not in this race");
  const mi = H ? "h" : "g", other = H ? d.guest : d.host, live = d.round > 0 && !d.winner && Number(b.round) === d.round && Date.now() >= ms(d.start_at) - 1000;

  if (b.action === "leave") {
    if (!d.guest) { await q("DELETE FROM races WHERE code=$1", [code]); return { ok: true }; }
    await q(`UPDATE races SET ${mi}left=true, winner=COALESCE(winner, $2), why=CASE WHEN winner IS NULL THEN 'quit' ELSE why END WHERE code=$1`, [code, other]);
    return { ok: true };
  }
  if (b.action === "step" && live) await q(`UPDATE races SET ${mi}n=$2 WHERE code=$1 AND round=$3 AND winner IS NULL`, [code, int(b.n, 0, 999), d.round]);
  if (b.action === "done" && live) {
    const ch = (Array.isArray(b.ch) ? b.ch : []).slice(0, 80).map((x) => int(x, 0, 5000));
    if (ch.length < 3 || ch.length % 2 === 0 || ch[0] !== d.a || ch[ch.length - 1] !== d.b) throw new HttpError(400, "That chain doesn't connect");
    // Only the first finisher gets through: the second update finds a winner already there.
    await q(`UPDATE races SET winner=$2, why='done', win=$3::jsonb, ${mi}n=$4 WHERE code=$1 AND round=$5 AND winner IS NULL`, [code, me, JSON.stringify({ n: int(b.n, 1, 999), t: int(b.t, 0, 1e8), ch }), int(b.n, 1, 999), d.round]);
  }
  if (b.action === "quit" && live) await q("UPDATE races SET winner=$2, why='quit' WHERE code=$1 AND round=$3 AND winner IS NULL", [code, other, d.round]);
  if (b.action === "next") {
    if (H ? d.gleft : d.hleft) throw new HttpError(409, "They left the race");
    if (d.winner && Number(b.round) === d.round) {
      const p = puzzle(b);
      await q(`UPDATE races SET ${mi}ready=true WHERE code=$1 AND round=$2`, [code, d.round]);
      await q(`UPDATE races SET round=round+1, a=$3, b=$4, par=$5, winner=NULL, why=NULL, win=NULL, hn=0, gn=0, hready=false, gready=false, at=now(), start_at=now() + $6 * interval '1 millisecond'
        WHERE code=$1 AND round=$2 AND hready AND gready`, [code, d.round, ...p, COUNTDOWN]);
    }
  }
  d = (await q(`UPDATE races SET ${mi}seen=now() WHERE code=$1 RETURNING *`, [code]))[0];
  if (!d) throw new HttpError(404, "That race has ended");
  return view(d, me);
});
