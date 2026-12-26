// Last Seen: real-life hide and seek on a live map (outdoor) or floor by floor in one building (indoor).
// Hiders run and hide. Hunters only see where each hider was LAST SEEN, refreshed every ping.
// One POST route; every phone calls {action:"tick"} every few seconds with its location.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";
import { NEW, INIT, HOST_ROLE, joinRole, validRole, shuffleRoles, fixTeams, startNew, tickNew, endNew, viewNew, actionNew, gallery, alertRoom, titleOf } from "../lib/live.js";

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
const OPTS = { variant: ["classic", "mrx", "out", "assassin", "treasure", "territory", "photo", "spy", "zombie", "ctf", "potato", "pichkari", "statue", "marco"], mode: ["outdoor", "indoor"], zone: [200, 500, 1000, 2000],
  mins: [5, 10, 15, 20, 30, 45, 60, 90], head: [1, 2, 3], ping: [30, 60, 120, 180, 300], items: ["off", "few", "lots"],
  dur: [1, 24, 72, 168], teams: [2, 3, 4], verify: ["gps", "code"], hints: ["on", "off"], cap: [20, 30, 60],
  pack: ["house", "outdoor", "college", "party", "mix"], count: [6, 8, 10], spies: [1, 2], caps: [1, 3, 5], lives: [1, 2, 3],
  top: Array.from({ length: 41 }, (_, i) => i), base: [0, 1, 2, 3], pkmode: ["ffa", "teams", "last", "boss"],
  goal: [30, 60, 100], lights: ["player", "auto"], sens: ["low", "mid", "high"] };
// variant "mrx" = Mr. X chase: one runner, everyone else hunts, no power-ups, Mr. X sees the detectives live.
const DEF = { variant: "classic", mode: "outdoor", zone: 500, mins: 20, head: 2, ping: 60, items: "few", top: 4, base: 0,
  dur: 24, teams: 2, verify: "gps", hints: "on", cap: 30, pack: "mix", count: 8, spies: 1, caps: 3, lives: 2, pkmode: "ffa", goal: 60, lights: "player", sens: "mid" };
// Indoor: spots everyone picks from. Floors run from -base (basements) to top (0 = ground).
const AREAS = ["Lift", "Stairs", "Corridor", "Lobby", "Room / flat", "Washroom", "Terrace", "Parking", "Other"];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SIDE = { ghost: "hider", decoy: "hider", radar: "hunter", fast: "hunter" };
const CATCH_M = 30, GRAB_M = 20, DANGER_M = 120, FRESH_S = 45, FAST_PING = 15;
// GPS accuracy: a reading of "±25 m" means the phone could really be up to 25 m away.
// Close-range checks allow for part of that error (capped), and very weak readings are refused.
const WEAK_M = 50;
const accOf = (p) => (typeof p.acc === "number" && p.acc > 0 ? p.acc : 15);
const near = (a, b, base) => dist(a.lat, a.lng, b.lat, b.lng) - Math.min(25, (accOf(a) + accOf(b)) / 2) <= base;
const weak = (p) => accOf(p) > WEAK_M;

const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const cleanAv = (a) => {
  a = a && typeof a === "object" ? a : {};
  return { t: clean(a.t, 16) || "?", em: !!a.em, g: String(a.g || "").replace(/[^#0-9a-zA-Z(),.% -]/g, "").slice(0, 160), f: /^[0-9a-z]{9}$/.test(String(a.f || "")) ? String(a.f) : "" };
};
const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
const okLatLng = (lat, lng) => lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const ms = (t) => (t ? new Date(t).getTime() : 0);

function dist(aLat, aLng, bLat, bLng) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// A point `m` metres from (lat,lng) at angle `a` (radians).
function offset(lat, lng, m, a) {
  const dLat = (m * Math.cos(a)) / 111320, dLng = (m * Math.sin(a)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lat + dLat, lng + dLng];
}
const randIn = (lat, lng, r) => offset(lat, lng, r * Math.sqrt(Math.random()), Math.random() * 2 * Math.PI);

async function getHunt(code) {
  const h = (await q("SELECT * FROM hunts WHERE code = $1", [code]))[0];
  if (!h) throw new HttpError(404, "No game with that code");
  return h;
}
const players = (code) => q("SELECT * FROM hunt_players WHERE code = $1 ORDER BY seen ASC", [code]);

function settingsOf(h) {
  const s = Object.assign({}, DEF, h.settings || {});
  for (const k in OPTS) if (!OPTS[k].includes(s[k])) s[k] = DEF[k];
  if (s.variant !== "classic") s.items = "off";
  if (["territory", "zombie", "ctf", "potato", "marco"].includes(s.variant)) s.mode = "outdoor";
  if (s.variant === "ctf" || s.variant === "pichkari") s.teams = 2;
  return s;
}

// Finish the round when time is up or every hider is caught.
async function maybeEnd(h, ps, now) {
  const sv = settingsOf(h);
  if (NEW.includes(sv.variant)) return endNew(h, sv, ps, now, false);
  if (h.status !== "running") return h;
  const hiders = ps.filter((p) => p.role === "hider");
  const free = hiders.filter((p) => !p.caught_at).length;
  let winner = null;
  if (now >= ms(h.end_at)) winner = free > 0 ? "hiders" : "hunters";
  else if (now >= ms(h.run_at) && hiders.length && free === 0) winner = "hunters";
  if (!winner) return h;
  const r = await q(
    "UPDATE hunts SET status='ended', winner=$2, end_at=LEAST(end_at, now()), updated=now() WHERE code=$1 AND status='running' RETURNING *",
    [h.code, winner]
  );
  return r[0] || (await getHunt(h.code));
}

// What this phone is allowed to see.
function view(h, ps, items, meId, now) {
  const s = settingsOf(h), me = ps.find((p) => p.pid === meId);
  if (!me) throw new HttpError(403, "You're not in this game");
  const running = h.status === "running", hunting = running && now >= ms(h.run_at);
  const indoor = s.mode === "indoor";
  const fresh = (p) => p.lat !== null && now - ms(p.at) < FRESH_S * 1000;
  const spectator = h.status === "ended" || (me.role === "hider" && me.caught_at);
  const radar = me.role === "hunter" && ms((me.fx || {}).radarUntil) > now;
  let danger = null;
  const catchable = [];
  const out = ps.map((p) => {
    const o = { pid: p.pid, name: p.name, av: p.av, role: p.role, host: p.pid === h.host, me: p.pid === meId,
      caught: !!p.caught_at, caughtAt: p.caught_at, caughtBy: p.caught_by, online: now - ms(p.seen) < 30000 };
    if (!running && h.status !== "ended") return o;
    const live = () => {
      if (indoor) { if (p.floor !== null) { o.floor = p.floor; o.area = p.area; o.at = p.fat; o.live = true; } }
      else if (p.lat !== null) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; }
    };
    if (p.pid === meId || spectator || p.role === me.role) live();
    else if (me.role === "hunter" && p.role === "hider" && !p.caught_at) {
      if (indoor) { if (hunting && p.pfloor !== null) { o.floor = p.pfloor; o.area = p.parea; o.at = p.pat; } }
      else if (hunting && p.plat !== null) { o.lat = p.plat; o.lng = p.plng; o.at = p.pat; o.out = !!p.outz; }
      if (hunting && radar) { live(); o.radar = true; }
      if (s.variant !== "out" && hunting && (indoor || (fresh(p) && fresh(me) && !weak(me) && !weak(p) && near(me, p, CATCH_M)))) catchable.push(p.pid);
    } else if ((s.variant === "mrx" || s.variant === "out") && me.role === "hider" && p.role === "hunter") live();
    else if (me.role === "hider" && p.role === "hunter" && hunting && !me.caught_at) {
      if (indoor) { if (me.floor !== null && p.floor === me.floor) danger = 0; }
      else if (fresh(p) && fresh(me)) {
        const d = dist(me.lat, me.lng, p.lat, p.lng);
        if (d <= DANGER_M && (danger === null || d < danger)) danger = Math.round(d);
      }
    }
    return o;
  });
  return {
    now, me: { pid: meId, role: me.role, host: meId === h.host, caught: !!me.caught_at, fx: me.fx || {}, pnext: me.role === "hider" ? me.pnext : null, out: !!me.outz,
      floor: me.floor, area: me.area },
    hunt: { code: h.code, status: h.status, settings: s, clat: h.clat, clng: h.clng, startAt: h.start_at, runAt: h.run_at, endAt: h.end_at,
      winner: h.winner, round: h.round, fastUntil: (h.fx || {}).fastUntil || null,
      loser: (h.fx || {}).loser || null, losers: (h.fx || {}).losers || null },
    players: out,
    items: running ? items.filter((i) => !i.taken_by).map((i) => ({ idx: i.idx, kind: i.kind, side: SIDE[i.kind], lat: i.lat, lng: i.lng, floor: i.floor, area: i.area })) : [],
    areas: AREAS,
    catchable, danger,
  };
}

// Indoor: at each ping, copy the hider's declared spot into "last seen" (unless a power-up says otherwise).
async function indoorPing(h, mine) {
  const now = Date.now(), s = settingsOf(h);
  if (h.status !== "running" || mine.role !== "hider" || mine.caught_at || now < ms(h.run_at) || mine.floor === null) return;
  if (s.variant !== "classic" && s.variant !== "mrx") return;
  if (mine.pnext && ms(mine.pnext) > now) return;
  const every = ms((h.fx || {}).fastUntil) > now ? FAST_PING : s.ping;
  const fx = Object.assign({}, mine.fx || {});
  let f = mine.floor, a = mine.area, snap = true;
  if (fx.ghost > 0) { fx.ghost--; snap = false; }
  else if (fx.decoy > 0) {
    fx.decoy--;
    const floors = []; for (let i = -s.base; i <= s.top; i++) if (i !== mine.floor) floors.push(i);
    f = floors.length ? pick(floors) : mine.floor; a = pick(AREAS.filter((x) => x !== mine.area));
  }
  await q(
    `UPDATE hunt_players SET ${snap ? "pfloor=$3, parea=$4, pat=now()," : ""} pnext=now() + interval '${every} seconds', fx=$5::jsonb WHERE code=$1 AND pid=$2`,
    [h.code, mine.pid, f, a, JSON.stringify(fx)]
  );
}

async function state(code, meId) {
  const now = Date.now();
  let h = await getHunt(code);
  let ps = await players(code);
  h = await maybeEnd(h, ps, now);
  const s = settingsOf(h);
  let v = NEW.includes(s.variant) && s.variant !== "out" ? await viewNew(h, s, ps, meId, now) : null;
  if (!v) {
    const items = h.status === "running" && s.variant === "classic" ? await q("SELECT * FROM hunt_items WHERE code=$1", [code]) : [];
    v = view(h, ps, items, meId, now);
  }
  // Reactions & chat: the last few messages in this room.
  v.chat = (await q("SELECT id, pid, name, text, at FROM hunt_chat WHERE code=$1 AND at > now() - interval '3 hours' ORDER BY id DESC LIMIT 25", [code])).reverse();
  return v;
}

export default route(["POST"], async (req) => {
  const me = (await caller(req)).id;
  const b = body(req);
  const code = clean(b.code, 6).toUpperCase();
  const name = clean(b.name, 20) || "Player";

  if (b.action === "create") {
    await q("DELETE FROM hunt_items WHERE code IN (SELECT code FROM hunts WHERE updated < now() - interval '2 days')", []);
    await q("DELETE FROM hunt_players WHERE code IN (SELECT code FROM hunts WHERE updated < now() - interval '2 days')", []);
    await q("DELETE FROM hunt_photos WHERE code IN (SELECT code FROM hunts WHERE updated < now() - interval '2 days')", []);
    await q("DELETE FROM hunt_votes WHERE code IN (SELECT code FROM hunts WHERE updated < now() - interval '2 days')", []);
    await q("DELETE FROM hunt_sigs WHERE code IN (SELECT code FROM hunts WHERE updated < now() - interval '2 days')", []);
    await q("DELETE FROM hunts WHERE updated < now() - interval '2 days' AND NOT (settings->>'variant' = 'assassin' AND status = 'running' AND end_at > now())", []);
    const variant = OPTS.variant.includes(b.variant) ? b.variant : "classic";
    let c = "";
    for (let i = 0; i < 20 && !c; i++) {
      const t = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
      const init = Object.assign({}, DEF, INIT[variant] || {}, { variant });
      const r = await q("INSERT INTO hunts (code, host, settings) VALUES ($1, $2, $3::jsonb) ON CONFLICT DO NOTHING RETURNING code", [t, me, JSON.stringify(init)]);
      if (r[0]) c = t;
    }
    if (!c) throw new HttpError(503, "Couldn't make a game code, try again");
    await q("INSERT INTO hunt_players (code, pid, name, av, role) VALUES ($1, $2, $3, $4::jsonb, $5)", [c, me, name, JSON.stringify(cleanAv(b.av)), HOST_ROLE[variant]]);
    return state(c, me);
  }

  if (!/^[A-Z]{4}$/.test(code)) throw new HttpError(400, "Game codes are 4 letters");
  const h = await getHunt(code);
  const ps = await players(code);
  const mine = ps.find((p) => p.pid === me);
  const isHost = h.host === me;
  const lobby = h.status === "lobby";

  if (b.action === "join") {
    if (!mine) {
      if (!lobby) throw new HttpError(409, "That game has already started");
      if (ps.length >= 20) throw new HttpError(409, "That game is full (20 players)");
      const role = joinRole(settingsOf(h), ps);
      await q("INSERT INTO hunt_players (code, pid, name, av, role) VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT DO NOTHING", [code, me, name, JSON.stringify(cleanAv(b.av)), role]);
    } else {
      await q("UPDATE hunt_players SET name=$3, av=$4::jsonb, seen=now() WHERE code=$1 AND pid=$2", [code, me, name, JSON.stringify(cleanAv(b.av))]);
    }
    await q("UPDATE hunts SET updated=now() WHERE code=$1", [code]);
    return state(code, me);
  }

  if (!mine) throw new HttpError(403, "You're not in this game");

  if (b.action === "tick") {
    const lat = num(b.lat), lng = num(b.lng), acc = num(b.acc);
    const now = Date.now();
    if (settingsOf(h).mode === "indoor") {
      await q("UPDATE hunt_players SET seen=now() WHERE code=$1 AND pid=$2", [code, me]);
      await indoorPing(h, mine);
    } else if (okLatLng(lat, lng)) {
      let set = "lat=$3, lng=$4, acc=$5, at=now(), seen=now()";
      const args = [code, me, lat, lng, acc];
      const fx = Object.assign({}, mine.fx || {});
      const sv = settingsOf(h);
      if (h.status === "running" && (sv.variant === "classic" || sv.variant === "mrx") && mine.role === "hider" && !mine.caught_at && now >= ms(h.run_at)) {
        const s = settingsOf(h);
        // Only reveal as "out of zone" when the phone is out even after allowing for GPS error.
        const out = h.clat !== null && dist(h.clat, h.clng, lat, lng) - Math.min(acc || 15, 40) > s.zone;
        const every = ms((h.fx || {}).fastUntil) > now ? FAST_PING : s.ping;
        if (out) set += ", plat=$3, plng=$4, pat=now(), outz=true";
        else if (!mine.pnext || ms(mine.pnext) <= now) {
          if (fx.ghost > 0) { fx.ghost--; set += ", outz=false"; }
          else if (fx.decoy > 0) {
            fx.decoy--;
            const [dl, dg] = offset(lat, lng, 150 + Math.random() * 150, Math.random() * 2 * Math.PI);
            args.push(dl, dg); set += ", plat=$6, plng=$7, pat=now(), outz=false";
          } else set += ", plat=$3, plng=$4, pat=now(), outz=false";
          set += `, pnext=now() + interval '${every} seconds'`;
        } else if (mine.outz) set += ", outz=false";
        args.push(JSON.stringify(fx)); set += `, fx=$${args.length}::jsonb`;
      }
      await q(`UPDATE hunt_players SET ${set} WHERE code=$1 AND pid=$2`, args);
    } else await q("UPDATE hunt_players SET seen=now() WHERE code=$1 AND pid=$2", [code, me]);
    if (h.status !== "lobby") await q("UPDATE hunts SET updated=now() WHERE code=$1", [code]);
    const sv2 = settingsOf(h);
    if (NEW.includes(sv2.variant) && h.status === "running") {
      const fresh2 = await players(code);
      await tickNew(h, sv2, fresh2.find((p) => p.pid === me), fresh2);
    }
    return state(code, me);
  }

  if (b.action === "spot") {
    const s = settingsOf(h), f = Number(b.floor);
    if (s.mode !== "indoor") throw new HttpError(400, "This game uses the map");
    if (!Number.isInteger(f) || f < -s.base || f > s.top) throw new HttpError(400, "Pick a floor in this building");
    if (!AREAS.includes(b.area)) throw new HttpError(400, "Pick a spot");
    await q("UPDATE hunt_players SET floor=$3, area=$4, fat=now(), seen=now() WHERE code=$1 AND pid=$2", [code, me, f, b.area]);
    const fresh = (await q("SELECT * FROM hunt_players WHERE code=$1 AND pid=$2", [code, me]))[0];
    await indoorPing(h, fresh);
    if (s.variant === "out") await tickNew(h, s, fresh, await players(code));
    return state(code, me);
  }

  if (b.action === "role") {
    if (!lobby) throw new HttpError(409, "Roles are locked once the game starts");
    const target = b.pid && isHost ? clean(b.pid, 64) : me;
    const role = validRole(settingsOf(h), b.role);
    if (!role) throw new HttpError(400, "No roles to pick in this game");
    if (role === "hider" && (settingsOf(h).variant === "mrx" || settingsOf(h).variant === "out")) await q("UPDATE hunt_players SET role='hunter' WHERE code=$1 AND pid<>$2", [code, target]);
    await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, target, role]);
    return state(code, me);
  }

  if (b.action === "shuffle") {
    if (!isHost || !lobby) throw new HttpError(403, "Only the host can do that");
    if (await shuffleRoles(code, settingsOf(h), ps, h.host)) return state(code, me);
    const ids = ps.map((p) => p.pid).sort(() => Math.random() - 0.5);
    const hunters = ["mrx", "out"].includes(settingsOf(h).variant) ? ids.length - 1 : Math.max(1, Math.round(ids.length / 4));
    for (let i = 0; i < ids.length; i++) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, ids[i], i < hunters ? "hunter" : "hider"]);
    return state(code, me);
  }

  if (b.action === "settings") {
    if (!isHost || !lobby) throw new HttpError(403, "Only the host can change settings");
    const s = settingsOf(h), n = b.settings || {};
    for (const k in OPTS) if (k !== "variant" && OPTS[k].includes(n[k])) s[k] = n[k];
    await q("UPDATE hunts SET settings=$2::jsonb, updated=now() WHERE code=$1", [code, JSON.stringify(s)]);
    await fixTeams(code, s);
    return state(code, me);
  }

  if (b.action === "start") {
    if (!isHost) throw new HttpError(403, "Only the host can start");
    if (!lobby) throw new HttpError(409, "Already started");
    const startAlert = () => alertRoom(h, ps, "🎮 " + titleOf(settingsOf(h).variant) + " has started!", mine.name + " started the game. Tap to jump in.", me);
    const s0 = settingsOf(h), indoor = s0.mode === "indoor";
    let lat = num(b.lat), lng = num(b.lng);
    if (NEW.includes(s0.variant) && s0.variant !== "out") {
      const needGps = ["territory", "zombie", "ctf", "potato", "marco"].includes(s0.variant);
      if (needGps && !okLatLng(lat, lng)) throw new HttpError(400, "Turn on location so the map can be set around you");
      if (!okLatLng(lat, lng)) { lat = null; lng = null; }
      if (ps.length < 2) throw new HttpError(400, "You need at least 2 players");
      await startNew(h, s0, ps, lat, lng);
      await startAlert();
      return state(code, me);
    }
    if (s0.variant === "out" && !indoor && !okLatLng(lat, lng)) throw new HttpError(400, "Turn on location so the play zone can be set around you");
    if (s0.variant === "out") { await startNew(h, s0, ps, indoor ? null : lat, indoor ? null : lng); await startAlert(); return state(code, me); }
    if (indoor) { lat = null; lng = null; }
    else if (!okLatLng(lat, lng)) throw new HttpError(400, "Turn on location so the play zone can be set around you");
    if (ps.length < 2) throw new HttpError(400, "You need at least 2 players");
    if (settingsOf(h).variant === "mrx" && ps.filter((p) => p.role === "hider").length !== 1) throw new HttpError(400, "Tap a player to make them Mr. X");
    if (!ps.some((p) => p.role === "hunter") || !ps.some((p) => p.role === "hider")) throw new HttpError(400, "You need at least 1 hunter and 1 hider");
    const s = settingsOf(h);
    await q(
      `UPDATE hunts SET status='running', clat=$2, clng=$3, start_at=now(), run_at=now() + interval '${s.head} minutes',
       end_at=now() + interval '${s.head + s.mins} minutes', winner=NULL, fx='{}'::jsonb, round=round+1, updated=now() WHERE code=$1`,
      [code, lat, lng]
    );
    await q(
      `UPDATE hunt_players SET caught_at=NULL, caught_by=NULL, plat=NULL, plng=NULL, pat=NULL, outz=false, fx='{}'::jsonb,
       pfloor=NULL, parea=NULL, pnext=now() + interval '${s.head} minutes' WHERE code=$1`, [code]
    );
    await q("DELETE FROM hunt_items WHERE code=$1", [code]);
    const n = s.items === "lots" ? 8 : s.items === "few" ? 4 : 0;
    const kinds = ["ghost", "radar", "decoy", "fast"];
    for (let i = 0; i < n; i++) {
      if (indoor) {
        const f = -s.base + Math.floor(Math.random() * (s.top + s.base + 1));
        await q("INSERT INTO hunt_items (code, idx, kind, lat, lng, floor, area) VALUES ($1, $2, $3, 0, 0, $4, $5)", [code, i, kinds[i % 4], f, pick(AREAS)]);
      } else {
        const [il, ig] = randIn(lat, lng, s.zone * 0.85);
        await q("INSERT INTO hunt_items (code, idx, kind, lat, lng) VALUES ($1, $2, $3, $4, $5)", [code, i, kinds[i % 4], il, ig]);
      }
    }
    await startAlert();
    return state(code, me);
  }

  if (b.action === "catch") {
    if (h.status !== "running" || Date.now() < ms(h.run_at)) throw new HttpError(409, "Hunting hasn't started");
    if (mine.role !== "hunter") throw new HttpError(403, "Only hunters can catch");
    const t = ps.find((p) => p.pid === clean(b.target, 64));
    if (!t || t.role !== "hider" || t.caught_at) throw new HttpError(400, "Nobody to catch");
    const fresh = (p) => p.lat !== null && Date.now() - ms(p.at) < FRESH_S * 1000;
    if (settingsOf(h).mode !== "indoor") {
      if (!fresh(t) || !fresh(mine)) throw new HttpError(400, "Waiting for a fresh location from both phones");
      if (weak(mine)) throw new HttpError(400, "Your GPS is too weak (±" + Math.round(accOf(mine)) + " m). Step into the open and try again");
      if (weak(t)) throw new HttpError(400, t.name + "'s GPS is too weak right now. Try again in a few seconds");
      if (!near(mine, t, CATCH_M)) throw new HttpError(400, "Get closer to catch " + t.name);
    }
    await q("UPDATE hunt_players SET caught_at=now(), caught_by=$3 WHERE code=$1 AND pid=$2 AND caught_at IS NULL", [code, t.pid, mine.name]);
    return state(code, me);
  }

  if (b.action === "caught") {
    if (h.status !== "running" || mine.role !== "hider") throw new HttpError(409, "Nothing to do");
    await q("UPDATE hunt_players SET caught_at=now(), caught_by=$3 WHERE code=$1 AND pid=$2 AND caught_at IS NULL", [code, me, clean(b.by, 20) || null]);
    return state(code, me);
  }

  if (b.action === "grab") {
    const now = Date.now();
    if (h.status !== "running") throw new HttpError(409, "Game isn't running");
    if (mine.role === "hider" && mine.caught_at) throw new HttpError(409, "You're out");
    if (mine.role === "hunter" && now < ms(h.run_at)) throw new HttpError(409, "Wait for the head start to end");
    const it = (await q("SELECT * FROM hunt_items WHERE code=$1 AND idx=$2", [code, Number(b.idx) | 0]))[0];
    if (!it || it.taken_by) throw new HttpError(409, "Someone already took it");
    if (SIDE[it.kind] !== mine.role) throw new HttpError(400, "That power-up is for " + SIDE[it.kind] + "s");
    if (settingsOf(h).mode === "indoor") {
      if (mine.floor !== it.floor || mine.area !== it.area) throw new HttpError(400, "Go to that spot and update where you are first");
    } else if (mine.lat === null || weak(mine) || dist(mine.lat, mine.lng, it.lat, it.lng) - Math.min(20, accOf(mine)) > GRAB_M) throw new HttpError(400, weak(mine) ? "GPS too weak, step into the open" : "Walk closer to grab it");
    const got = await q("UPDATE hunt_items SET taken_by=$3, taken_at=now() WHERE code=$1 AND idx=$2 AND taken_by IS NULL RETURNING idx", [code, it.idx, me]);
    if (!got[0]) throw new HttpError(409, "Someone already took it");
    const fx = Object.assign({}, mine.fx || {});
    if (it.kind === "ghost") fx.ghost = (fx.ghost || 0) + 2;
    if (it.kind === "decoy") fx.decoy = (fx.decoy || 0) + 1;
    if (it.kind === "radar") fx.radarUntil = now + 20000;
    if (it.kind === "fast") {
      const hfx = Object.assign({}, h.fx || {}, { fastUntil: now + 180000 });
      await q("UPDATE hunts SET fx=$2::jsonb WHERE code=$1", [code, JSON.stringify(hfx)]);
      await q(`UPDATE hunt_players SET pnext=LEAST(pnext, now() + interval '${FAST_PING} seconds') WHERE code=$1 AND role='hider'`, [code]);
    }
    await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, me, JSON.stringify(fx)]);
    const out = await state(code, me);
    out.got = it.kind;
    return out;
  }

  if (b.action === "end" && NEW.includes(settingsOf(h).variant)) {
    if (!isHost || h.status !== "running") throw new HttpError(403, "Only the host can end the game");
    await endNew(h, settingsOf(h), ps, Date.now(), true);
    return state(code, me);
  }

  if (b.action === "gallery") return gallery(h, b.item, me);

  if (b.action === "say") {
    const text = String(b.text || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 100);
    if (!text) throw new HttpError(400, "Say something");
    const last = (await q("SELECT at FROM hunt_chat WHERE code=$1 AND pid=$2 ORDER BY id DESC LIMIT 1", [code, me]))[0];
    if (last && Date.now() - ms(last.at) < 700) throw new HttpError(429, "Slow down 😅");
    await q("INSERT INTO hunt_chat (code, pid, name, text) VALUES ($1, $2, $3, $4)", [code, me, mine.name, text]);
    await q("DELETE FROM hunt_chat WHERE code=$1 AND id < (SELECT COALESCE(MAX(id),0) - 200 FROM hunt_chat WHERE code=$1)", [code]);
    return state(code, me);
  }

  const an = await actionNew(b, h, settingsOf(h), ps, mine, isHost);
  if (an && an.raw) return an.raw;
  if (an) return state(code, me);

  if (b.action === "end") {
    if (!isHost || h.status !== "running") throw new HttpError(403, "Only the host can end the game");
    const free = ps.filter((p) => p.role === "hider" && !p.caught_at).length;
    await q("UPDATE hunts SET status='ended', winner=$2, end_at=now(), updated=now() WHERE code=$1 AND status='running'", [code, free ? "hiders" : "hunters"]);
    return state(code, me);
  }

  if (b.action === "again") {
    if (!isHost || h.status !== "ended") throw new HttpError(403, "Only the host can start a new round");
    const sv = settingsOf(h);
    await q("UPDATE hunts SET status='lobby', winner=NULL, start_at=NULL, run_at=NULL, end_at=NULL, fx='{}'::jsonb, updated=now() WHERE code=$1", [code]);
    await q("UPDATE hunt_players SET caught_at=NULL, caught_by=NULL, plat=NULL, plng=NULL, pat=NULL, pfloor=NULL, parea=NULL, outz=false, fx='{}'::jsonb WHERE code=$1", [code]);
    if (sv.variant === "treasure") await q("DELETE FROM hunt_items WHERE code=$1 AND kind<>'clue'", [code]);
    else await q("DELETE FROM hunt_items WHERE code=$1", [code]);
    await q("DELETE FROM hunt_photos WHERE code=$1", [code]);
    await q("DELETE FROM hunt_votes WHERE code=$1", [code]);
    if (sv.variant === "out") await q("UPDATE hunt_players SET role='hunter' WHERE code=$1 AND pid<>$2 AND role='hider'", [code, (h.fx || {}).origin || ""]);
    // Marco Polo: whoever was found last is Marco next.
    const nx = sv.variant === "marco" && ps.find((p) => p.pid === (h.fx || {}).last);
    if (nx) await q("UPDATE hunt_players SET role = CASE WHEN pid=$2 THEN 'marco' ELSE 'polo' END WHERE code=$1", [code, nx.pid]);
    return state(code, me);
  }

  if (b.action === "leave") {
    await q("DELETE FROM hunt_players WHERE code=$1 AND pid=$2", [code, me]);
    const rest = ps.filter((p) => p.pid !== me);
    if (!rest.length) {
      await q("DELETE FROM hunt_items WHERE code=$1", [code]);
      await q("DELETE FROM hunts WHERE code=$1", [code]);
    } else if (isHost) await q("UPDATE hunts SET host=$2 WHERE code=$1", [code, rest[0].pid]);
    return { ok: true };
  }

  throw new HttpError(400, "Unknown action");
});
