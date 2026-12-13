// Extra live games that run on the Last Seen engine (api/hunt.js):
//   out       Last One Out  – one hides, seekers get hot/cold hints, whoever finds them squeezes in; last seeker loses
//   assassin  Assassin      – secret target + silly weapon; eliminate your target, inherit theirs; last one alive wins
//   treasure  Treasure Hunt – host hides clue spots; teams race through them (GPS or code word)
//   territory Territory Wars – capture map squares by standing in them; most squares at the end wins
//   photo     Photo Hunt    – snap everything on the list, then vote for the best shots
//   spy       Spyfall       – everyone knows the secret place except the spy; ask questions, vote out the spy
import { q } from "./db.js";
import { HttpError } from "./http.js";
import { notify } from "./push.js";

const TITLE = { classic: "Last Seen", mrx: "Mr. X", out: "Last One Out", assassin: "Assassin", treasure: "Treasure Hunt", territory: "Territory Wars", photo: "Photo Hunt", spy: "Spyfall" };
// Tell everyone in a game (except `skip`) via push, if they turned alerts on.
export function alertRoom(h, ps, title, body, skip) {
  return notify(ps.map((p) => p.pid).filter((id) => id !== skip), { title, body, url: "/?hunt=" + h.code, tag: "hunt-" + h.code });
}
export const titleOf = (v) => TITLE[v] || "Clueless";

export const NEW = ["out", "assassin", "treasure", "territory", "photo", "spy"];
export const TEAMS = ["t1", "t2", "t3", "t4"];
export const INIT = {
  classic: {},
  mrx: { ping: 120, items: "off" },
  out: { ping: 60, items: "off", head: 2, mins: 15 },
  assassin: { dur: 24 },
  treasure: { verify: "gps", teams: 2, mins: 60, hints: "on" },
  territory: { zone: 500, teams: 2, mins: 20, cap: 30 },
  photo: { pack: "mix", count: 8, mins: 10 },
  spy: { mins: 10, spies: 1 },
};
export const HOST_ROLE = { classic: "hunter", mrx: "hunter", out: "hunter", assassin: "player", treasure: "gm", territory: "t1", photo: "player", spy: "player" };

const WEAPONS = ["a spoon", "a pen", "a ₹10 coin", "a sticky note", "a hair clip", "a bottle cap", "a rubber band", "a tissue",
  "a key", "a straw", "a chocolate wrapper", "a paper clip", "a pencil", "a sugar sachet", "a matchbox", "a bindi packet"];
export const PACKS = {
  house: ["Something older than you", "A mug with words on it", "Something that's yellow", "A plant", "Your best impression of a statue",
    "Something with a face on it", "A shoe that isn't yours", "Something fluffy", "Something round", "The weirdest thing in the fridge",
    "A book with a red cover", "Something that makes noise", "A spoon reflection selfie", "Something striped", "A sock with a pattern"],
  outdoor: ["A dog", "A red car", "A street sign with a number", "A flower", "A cloud with a shape", "Someone's shadow",
    "A tree taller than a building", "Something blue", "A bird", "A puddle or water", "Graffiti or a mural", "A bicycle",
    "A tea stall", "A funny shop name", "An auto rickshaw"],
  college: ["A notice board", "Someone sleeping (with permission)", "A vending machine", "The canteen menu", "A lab coat",
    "A library book stack", "Your ID card (hide the details)", "A whiteboard with leftover writing", "Someone in formals",
    "A college mascot or logo", "A water cooler", "A group study", "A broken chair", "Chai in a cutting glass", "A lost-and-found item"],
  party: ["A group jump photo", "Someone mid-dance", "A drink that's blue", "The messiest table", "A fake candid",
    "A human pyramid", "Matching outfits", "Someone laughing hard", "The snack everyone loves", "A dramatic pose",
    "A selfie with the host", "A shoe pile", "A bad-hair moment", "Something glowing", "The DJ or playlist"],
};
// Spyfall: desi places, each with roles for the non-spies.
export const SPY = [
  ["Mumbai local train", ["Daily commuter", "Vendor", "Ticket checker", "College student", "Dabbawala", "Office goer"]],
  ["Goa beach shack", ["Tourist", "Waiter", "Lifeguard", "DJ", "Shack owner", "Surfer"]],
  ["Big Indian wedding", ["Groom", "Bride's aunt", "Caterer", "Photographer", "DJ", "Pandit"]],
  ["Cricket stadium", ["Batsman", "Umpire", "Commentator", "Fan", "Groundsman", "Cheerleader"]],
  ["Bollywood film set", ["Director", "Hero", "Stuntman", "Makeup artist", "Spot boy", "Choreographer"]],
  ["College canteen", ["Canteen uncle", "Fresher", "Professor", "Topper", "Backbencher", "Cashier"]],
  ["Hospital", ["Doctor", "Nurse", "Patient", "Ward boy", "Visitor", "Receptionist"]],
  ["Police station", ["Inspector", "Constable", "Complainant", "Lawyer", "Journalist", "Suspect"]],
  ["Railway station", ["Coolie", "Passenger", "Station master", "Chaiwala", "Ticket checker", "Announcer"]],
  ["Airport", ["Pilot", "Air hostess", "Security officer", "Traveller", "Duty-free seller", "Ground staff"]],
  ["Village mela", ["Ferris wheel operator", "Balloon seller", "Kid", "Magician", "Sweet seller", "Sarpanch"]],
  ["Cinema hall", ["Ticket checker", "Popcorn seller", "Movie buff", "Couple", "Projectionist", "Usher"]],
  ["Gym", ["Trainer", "Bodybuilder", "Beginner", "Receptionist", "Yoga teacher", "Protein shake guy"]],
  ["Chai tapri", ["Chaiwala", "Office goer", "Auto driver", "Student", "Newspaper reader", "Biscuit seller"]],
  ["IT office", ["Manager", "Intern", "Developer", "HR", "Security guard", "Pantry staff"]],
  ["School classroom", ["Class teacher", "Monitor", "Backbencher", "Principal", "Peon", "New student"]],
  ["Hill station hotel", ["Honeymoon couple", "Receptionist", "Room service", "Tour guide", "Family on holiday", "Chef"]],
  ["Shopping mall", ["Shopper", "Security guard", "Salesperson", "Food court cook", "Lost kid", "Mall manager"]],
  ["Kirana store", ["Shopkeeper", "Delivery boy", "Aunty buying atta", "Kid buying chocolate", "Supplier", "Neighbour"]],
  ["Barber shop", ["Barber", "Customer", "Uncle reading the paper", "Apprentice", "Shampoo guy", "Owner"]],
  ["Highway dhaba", ["Truck driver", "Cook", "Waiter", "Family on a road trip", "Owner", "Biker"]],
  ["Bank", ["Cashier", "Manager", "Customer", "Security guard", "Loan agent", "Clerk"]],
  ["College hostel", ["Warden", "Roommate", "Mess cook", "Senior", "Fresher", "Watchman"]],
  ["Temple", ["Priest", "Devotee", "Flower seller", "Shoe keeper", "Bell ringer", "Tourist"]],
];
PACKS.mix = [...PACKS.house.slice(0, 5), ...PACKS.outdoor.slice(0, 5), ...PACKS.college.slice(0, 3), ...PACKS.party.slice(0, 4)];

const ms = (t) => (t ? new Date(t).getTime() : 0);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export function dist(aLat, aLng, bLat, bLng) {
  const R = 6371000, r = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const fresh = (p, now) => p.lat !== null && now - ms(p.at) < 45000;
// GPS accuracy helpers (see api/hunt.js): allow for part of the reported error, refuse very weak fixes.
const accOf = (p) => (typeof p.acc === "number" && p.acc > 0 ? p.acc : 15);
const weak = (p) => accOf(p) > 50;
const gap = (a, b) => dist(a.lat, a.lng, b.lat, b.lng) - Math.min(25, (accOf(a) + accOf(b)) / 2);
const teamsOf = (s) => TEAMS.slice(0, s.teams);

// ---------- lobby helpers ----------
export function joinRole(s, ps) {
  if (s.variant === "mrx" || s.variant === "out") return "hunter";
  if (s.variant === "assassin" || s.variant === "photo" || s.variant === "spy") return "player";
  if (s.variant === "treasure" || s.variant === "territory") {
    const T = teamsOf(s), n = (t) => ps.filter((p) => p.role === t).length;
    return T.reduce((a, b) => (n(b) < n(a) ? b : a), T[0]);
  }
  return "hider";
}
export function validRole(s, role) {
  if (s.variant === "treasure" || s.variant === "territory") return teamsOf(s).includes(role) ? role : null;
  if (s.variant === "assassin" || s.variant === "photo" || s.variant === "spy") return null;
  return role === "hunter" ? "hunter" : "hider";
}
export async function shuffleRoles(code, s, ps, host) {
  const ids = shuffle(ps.map((p) => p.pid));
  if (s.variant === "treasure" || s.variant === "territory") {
    const players = s.variant === "treasure" ? ids.filter((x) => x !== host) : ids, T = teamsOf(s);
    for (let i = 0; i < players.length; i++) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, players[i], T[i % T.length]]);
    if (s.variant === "treasure") await q("UPDATE hunt_players SET role='gm' WHERE code=$1 AND pid=$2", [code, host]);
    return true;
  }
  if (s.variant === "assassin" || s.variant === "photo" || s.variant === "spy") return true;
  return false;
}
// After a teams-count change, put anyone on a removed team back on team 1.
export async function fixTeams(code, s) {
  if (s.variant === "treasure" || s.variant === "territory")
    await q("UPDATE hunt_players SET role='t1' WHERE code=$1 AND role LIKE 't%' AND role <> ALL($2::text[])", [code, teamsOf(s)]);
}

// ---------- start ----------
export async function startNew(h, s, ps, lat, lng) {
  const code = h.code, players = ps.map((p) => p.pid);
  const setRun = async (headMin, mins, fx) =>
    q(`UPDATE hunts SET status='running', clat=$2, clng=$3, start_at=now(), run_at=now() + interval '${headMin} minutes',
       end_at=now() + interval '${headMin + mins} minutes', winner=NULL, fx=$4::jsonb, round=round+1, updated=now() WHERE code=$1`,
      [code, lat, lng, JSON.stringify(fx || {})]);
  await q(`UPDATE hunt_players SET caught_at=NULL, caught_by=NULL, plat=NULL, plng=NULL, pat=NULL, pfloor=NULL, parea=NULL, outz=false,
     fx='{}'::jsonb, pnext=NULL WHERE code=$1`, [code]);
  await q("DELETE FROM hunt_photos WHERE code=$1", [code]);
  await q("DELETE FROM hunt_votes WHERE code=$1", [code]);

  if (s.variant === "out") {
    const hiders = ps.filter((p) => p.role === "hider");
    if (hiders.length !== 1) throw new HttpError(400, "Tap a player to make them the one who hides");
    if (ps.length < 2) throw new HttpError(400, "You need at least 2 players");
    await q("DELETE FROM hunt_items WHERE code=$1", [code]);
    await setRun(s.head, s.mins, { origin: hiders[0].pid });
    await q(`UPDATE hunt_players SET pnext=now() + interval '${s.head} minutes' WHERE code=$1`, [code]);
    return;
  }
  if (s.variant === "assassin") {
    if (ps.length < 3) throw new HttpError(400, "Assassin needs at least 3 players");
    const ring = shuffle(players), wp = shuffle(WEAPONS);
    await setRun(0, s.dur * 60, {});
    for (let i = 0; i < ring.length; i++)
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, ring[i], JSON.stringify({ target: ring[(i + 1) % ring.length], weapon: wp[i % wp.length], kills: 0 })]);
    return;
  }
  if (s.variant === "treasure") {
    const clues = await q("SELECT * FROM hunt_items WHERE code=$1 AND kind='clue' ORDER BY idx", [code]);
    if (!clues.length) throw new HttpError(400, "Add at least 1 clue first");
    if (s.verify === "gps" && clues.some((c) => !c.lat && !c.lng)) throw new HttpError(400, "Every clue needs a spot. Stand there and tap 📍 for it.");
    if (s.verify === "code" && clues.some((c) => !c.word)) throw new HttpError(400, "Every clue needs a code word in code-word mode");
    const T = teamsOf(s).filter((t) => ps.some((p) => p.role === t));
    if (!T.length) throw new HttpError(400, "Put at least 1 player on a team");
    const prog = {}; T.forEach((t, i) => (prog[t] = { n: 0, off: i % clues.length, times: [] }));
    await q("UPDATE hunt_items SET taken_by=NULL, taken_at=NULL WHERE code=$1", [code]);
    await setRun(0, s.mins, { prog, total: clues.length });
    return;
  }
  if (s.variant === "territory") {
    const T = teamsOf(s).filter((t) => ps.some((p) => p.role === t));
    if (T.length < 2) throw new HttpError(400, "You need players on at least 2 teams");
    await q("DELETE FROM hunt_items WHERE code=$1", [code]);
    const size = Math.round(s.zone / 4), n = Math.ceil(s.zone / size);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (Math.hypot(i * size, j * size) > s.zone) continue;
      const cl = lat + (j * size) / 111320, cg = lng + (i * size) / (111320 * Math.cos((lat * Math.PI) / 180));
      await q("INSERT INTO hunt_items (code, idx, kind, lat, lng) VALUES ($1, $2, 'cell', $3, $4)", [code, (i + 50) * 100 + (j + 50), cl, cg]);
    }
    await setRun(0, s.mins, { cell: size });
    return;
  }
  if (s.variant === "photo") {
    const items = shuffle(PACKS[s.pack] || PACKS.mix).slice(0, s.count);
    await setRun(0, s.mins, { items });
  }
  if (s.variant === "spy") {
    if (ps.length < 3) throw new HttpError(400, "Spyfall needs at least 3 players");
    const nSpy = s.spies === 2 && ps.length >= 6 ? 2 : 1;
    const ids = shuffle(players), spies = ids.slice(0, nSpy), loc = Math.floor(Math.random() * SPY.length);
    const jobs = shuffle(SPY[loc][1]), roles = {};
    ids.slice(nSpy).forEach((id, i) => (roles[id] = jobs[i % jobs.length]));
    await setRun(0, s.mins, { loc, spies, roles });
  }
}

// ---------- every tick (location updates) ----------
export async function tickNew(h, s, mine, ps) {
  const now = Date.now(), code = h.code, fx = Object.assign({}, h.fx || {});
  if (h.status !== "running") return;
  if (s.variant === "out" && mine.role === "hunter" && now >= ms(h.run_at) && (!mine.pnext || ms(mine.pnext) <= now)) {
    const o = ps.find((p) => p.pid === fx.origin);
    let band = null;
    if (o && s.mode === "indoor") {
      if (mine.floor !== null && o.floor !== null) {
        const d = Math.abs(mine.floor - o.floor);
        band = d === 0 && mine.area === o.area ? "burning" : d === 0 ? "hot" : d <= 2 ? "warm" : "cold";
      }
    } else if (o && fresh(o, now) && fresh(mine, now) && !weak(mine) && !weak(o)) {
      const d = dist(mine.lat, mine.lng, o.lat, o.lng);
      band = d < 40 ? "burning" : d < 100 ? "hot" : d < 250 ? "warm" : "cold";
    }
    const pfx = Object.assign({}, mine.fx || {}, { hint: band, hintAt: now });
    await q(`UPDATE hunt_players SET fx=$3::jsonb, pnext=now() + interval '${s.ping} seconds' WHERE code=$1 AND pid=$2`, [code, mine.pid, JSON.stringify(pfx)]);
  }
  if (s.variant === "treasure" && s.verify === "gps" && mine.role !== "gm" && fresh(mine, now)) {
    const c = await currentClue(code, fx, mine.role);
    if (c && !weak(mine) && dist(mine.lat, mine.lng, c.lat, c.lng) - Math.min(20, accOf(mine)) <= 20) await advance(h, mine.role, mine.name);
  }
  if (s.variant === "territory" && mine.lat !== null && TEAMS.includes(mine.role)) {
    const size = fx.cell, pf = Object.assign({}, mine.fx || {});
    const ex = ((mine.lng - h.clng) * 111320 * Math.cos((h.clat * Math.PI) / 180)) / size, ey = ((mine.lat - h.clat) * 111320) / size;
    const i = Math.round(ex), j = Math.round(ey);
    const idx = (i + 50) * 100 + (j + 50);
    // How far inside the square you are (0 = on the edge). Near an edge, GPS error could put you next door,
    // so we only count you once you're clearly inside; until then progress pauses instead of resetting.
    const inside = (0.5 - Math.max(Math.abs(ex - i), Math.abs(ey - j))) * size;
    const sure = !weak(mine) && inside >= Math.min(accOf(mine), size / 4);
    pf.weak = weak(mine);
    const cell = (await q("SELECT * FROM hunt_items WHERE code=$1 AND idx=$2 AND kind='cell'", [code, idx]))[0];
    if (!sure) {
      if (pf.cell !== idx && pf.since) pf.since = Math.min(now, pf.since + 3000);
      pf.unsure = true;
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid, JSON.stringify(pf)]);
      return;
    }
    pf.unsure = false;
    if (!cell) { pf.cell = null; pf.since = null; }
    else if (pf.cell !== idx) { pf.cell = idx; pf.since = now; }
    else if (cell.area !== mine.role) {
      const enemy = ps.some((p) => p.pid !== mine.pid && p.role !== mine.role && TEAMS.includes(p.role) && fresh(p, now) && cellOf(h, size, p) === idx);
      pf.contested = enemy;
      if (enemy) pf.since = now;
      else if (now - pf.since >= s.cap * 1000) {
        await q("UPDATE hunt_items SET area=$3, taken_at=now(), taken_by=$4 WHERE code=$1 AND idx=$2", [code, idx, mine.role, mine.name]);
        pf.since = now; pf.caps = (pf.caps || 0) + 1;
      }
    } else { pf.since = now; pf.contested = false; }
    await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid, JSON.stringify(pf)]);
  }
}
const cellOf = (h, size, p) => {
  const i = Math.round(((p.lng - h.clng) * 111320 * Math.cos((h.clat * Math.PI) / 180)) / size), j = Math.round(((p.lat - h.clat) * 111320) / size);
  return (i + 50) * 100 + (j + 50);
};

async function currentClue(code, fx, team) {
  const pr = (fx.prog || {})[team];
  if (!pr || pr.n >= fx.total) return null;
  const k = (pr.off + pr.n) % fx.total;
  return (await q("SELECT * FROM hunt_items WHERE code=$1 AND kind='clue' ORDER BY idx OFFSET $2 LIMIT 1", [code, k]))[0] || null;
}
// Move a team to its next clue; the WHERE clause stops two phones advancing twice.
async function advance(h, team, by) {
  const pr = ((h.fx || {}).prog || {})[team];
  if (!pr) return false;
  const next = Object.assign({}, pr, { n: pr.n + 1, times: [...(pr.times || []), { at: Date.now(), by }] });
  const r = await q(
    `UPDATE hunts SET fx = jsonb_set(fx, ARRAY['prog', $2::text], $3::jsonb), updated=now()
     WHERE code=$1 AND status='running' AND (fx->'prog'->$2->>'n')::int = $4 RETURNING fx`,
    [h.code, team, JSON.stringify(next), pr.n]
  );
  if (r[0]) h.fx = r[0].fx;
  return !!r[0];
}

// ---------- ending ----------
export async function endNew(h, s, ps, now, force) {
  if (s.variant === "spy" && h.status === "last" && now >= ((h.fx || {}).lastUntil || 0)) return spyFinish(h, "players", "missed");
  if (s.variant === "spy" && h.status === "vote" && force) return spyResolve(h, ps);
  if (h.status === "vote") return h;
  if (h.status !== "running") return h;
  const fx = Object.assign({}, h.fx || {});
  const timeUp = now >= ms(h.end_at);
  let winner = null;
  if (s.variant === "out") {
    const seekers = ps.filter((p) => p.role === "hunter");
    if (now >= ms(h.run_at) && seekers.length <= 1) { winner = "done"; fx.loser = seekers[0] ? seekers[0].pid : null; }
    else if (timeUp || force) { winner = "time"; fx.losers = seekers.map((p) => p.pid); }
  } else if (s.variant === "assassin") {
    const alive = ps.filter((p) => !p.caught_at);
    if (alive.length <= 1) winner = alive[0] ? alive[0].pid : "none";
    else if (timeUp || force) winner = alive.slice().sort((a, b) => ((b.fx || {}).kills || 0) - ((a.fx || {}).kills || 0))[0].pid;
  } else if (s.variant === "treasure") {
    const pr = fx.prog || {}, T = Object.keys(pr);
    const done = T.filter((t) => pr[t].n >= fx.total);
    if ((T.length && done.length === T.length) || timeUp || force) {
      const rank = T.slice().sort((a, b) => pr[b].n - pr[a].n || lastAt(pr[a]) - lastAt(pr[b]));
      winner = rank[0] || "none";
    }
  } else if (s.variant === "territory") {
    if (timeUp || force) {
      const cells = await q("SELECT area FROM hunt_items WHERE code=$1 AND kind='cell'", [h.code]);
      const sc = {}; cells.forEach((c) => { if (c.area) sc[c.area] = (sc[c.area] || 0) + 1; });
      const T = Object.keys(sc).sort((a, b) => sc[b] - sc[a]);
      winner = !T.length ? "none" : T.length > 1 && sc[T[0]] === sc[T[1]] ? "tie" : T[0];
      fx.score = sc;
    }
  } else if (s.variant === "spy") {
    if (h.status === "running" && (timeUp || force)) {
      const r = await q("UPDATE hunts SET status='vote', fx = fx || '{\"why\":\"time\"}'::jsonb, updated=now() WHERE code=$1 AND status='running' RETURNING *", [h.code]);
      if (r[0]) await alertRoom(h, ps, "🕵️ Spyfall: time to vote", "Who's the spy? Vote now.");
      return r[0] || h;
    }
    return h;
  } else if (s.variant === "photo") {
    if (timeUp || force) {
      const r = await q("UPDATE hunts SET status='vote', end_at=LEAST(end_at, now()), updated=now() WHERE code=$1 AND status='running' RETURNING *", [h.code]);
      if (r[0]) await alertRoom(h, ps, "📸 Photo Hunt: voting is open", "Pick the best photo for each one.");
      return r[0] || h;
    }
  }
  if (!winner) return h;
  const r = await q(
    "UPDATE hunts SET status='ended', winner=$2, fx=$3::jsonb, end_at=LEAST(end_at, now()), updated=now() WHERE code=$1 AND status='running' RETURNING *",
    [h.code, winner, JSON.stringify(fx)]
  );
  return r[0] || h;
}
async function spyFinish(h, winner, how, extra) {
  const fx = Object.assign({}, h.fx || {}, { how }, extra || {});
  const r = await q("UPDATE hunts SET status='ended', winner=$2, fx=$3::jsonb, end_at=LEAST(end_at, now()), updated=now() WHERE code=$1 AND status IN ('running','vote','last') RETURNING *",
    [h.code, winner, JSON.stringify(fx)]);
  return r[0] || h;
}
// Count the vote. The most-voted player (no tie) is accused: a spy gets one last guess at the place, anyone else means the spy wins.
async function spyResolve(h, ps) {
  const vt = await q("SELECT voter, pid FROM hunt_votes WHERE code=$1 AND item=$2", [h.code, h.round]);
  const n = {}; vt.forEach((v) => (n[v.pid] = (n[v.pid] || 0) + 1));
  const top = Object.keys(n).sort((a, b) => n[b] - n[a]);
  const fx = h.fx || {}, tally = n;
  if (!top.length || (top.length > 1 && n[top[0]] === n[top[1]])) return spyFinish(h, "spies", "tie", { tally });
  if (!(fx.spies || []).includes(top[0])) return spyFinish(h, "spies", "wrong", { tally, accused: top[0] });
  const nf = Object.assign({}, fx, { tally, accused: top[0], lastUntil: Date.now() + 45000 });
  const r = await q("UPDATE hunts SET status='last', fx=$2::jsonb, updated=now() WHERE code=$1 AND status='vote' RETURNING *", [h.code, JSON.stringify(nf)]);
  return r[0] || h;
}
const lastAt = (p) => (p.times && p.times.length ? p.times[p.times.length - 1].at : Infinity);

async function photoScores(code) {
  const ph = await q("SELECT pid, item FROM hunt_photos WHERE code=$1", [code]);
  const vt = await q("SELECT item, voter, pid FROM hunt_votes WHERE code=$1", [code]);
  const sc = {};
  ph.forEach((p) => (sc[p.pid] = (sc[p.pid] || 0) + 1));
  vt.forEach((v) => (sc[v.pid] = (sc[v.pid] || 0) + 2));
  return { sc, ph, vt };
}

// ---------- what each phone sees ----------
export async function viewNew(h, s, ps, meId, now) {
  const me = ps.find((p) => p.pid === meId);
  if (!me) throw new HttpError(403, "You're not in this game");
  const fx = h.fx || {}, running = h.status === "running", ended = h.status === "ended";
  const base = (p) => ({ pid: p.pid, name: p.name, av: p.av, role: p.role, host: p.pid === h.host, me: p.pid === meId,
    caught: !!p.caught_at, caughtAt: p.caught_at, caughtBy: p.caught_by, online: now - ms(p.seen) < 30000 });
  const hunt = { code: h.code, status: h.status, settings: s, clat: h.clat, clng: h.clng, startAt: h.start_at, runAt: h.run_at, endAt: h.end_at,
    winner: h.winner, round: h.round };
  const out = { now, hunt, me: { pid: meId, role: me.role, host: meId === h.host, caught: !!me.caught_at, fx: {} }, players: [], items: [] };

  if (s.variant === "assassin") {
    const mf = me.fx || {}, byId = (id) => ps.find((p) => p.pid === id);
    out.players = ps.map((p) => Object.assign(base(p), { kills: (p.fx || {}).kills || 0 }));
    if (running && !me.caught_at && mf.target) {
      const t = byId(mf.target);
      out.me.target = t ? { pid: t.pid, name: t.name, av: t.av } : null;
      out.me.weapon = mf.weapon;
      out.me.claimed = !!(t && (t.fx || {}).pending && t.fx.pending.by === meId);
    }
    if (running && mf.pending) { const k = byId(mf.pending.by); out.me.pending = k ? { name: k.name, av: k.av } : null; }
    out.me.kills = mf.kills || 0;
    out.feed = ps.filter((p) => p.caught_at).sort((a, b) => ms(b.caught_at) - ms(a.caught_at)).map((p) => ({ name: p.name, by: p.caught_by, at: p.caught_at }));
    if (ended) out.winnerName = (byId(h.winner) || {}).name || null;
    return out;
  }

  if (s.variant === "photo") {
    out.players = ps.map(base);
    out.items = fx.items || [];
    const { sc, ph, vt } = await photoScores(h.code);
    out.mine = ph.filter((p) => p.pid === meId).map((p) => p.item);
    out.counts = out.items.map((_, i) => ph.filter((p) => p.item === i).length);
    if (h.status === "vote" || ended) {
      out.myVotes = {}; vt.filter((v) => v.voter === meId).forEach((v) => (out.myVotes[v.item] = v.pid));
      out.voters = [...new Set(vt.map((v) => v.voter))].length;
      out.scores = sc;
      out.votes = {}; vt.forEach((v) => { const k = v.item + ":" + v.pid; out.votes[k] = (out.votes[k] || 0) + 1; });
    }
    return out;
  }

  if (s.variant === "spy") {
    const spies = fx.spies || [], isSpy = spies.includes(meId), over = ended;
    out.players = ps.map(base);
    out.places = SPY.map((x) => x[0]);
    out.me.spy = isSpy;
    if (h.status !== "lobby") {
      out.me.place = isSpy && !over ? null : (SPY[fx.loc] || [])[0];
      out.me.job = isSpy ? "Spy" : (fx.roles || {})[meId] || null;
      out.spyCount = spies.length;
    }
    if (h.status === "vote" || h.status === "last" || over) {
      const vt = await q("SELECT voter, pid FROM hunt_votes WHERE code=$1 AND item=$2", [h.code, h.round]);
      out.myVote = (vt.find((v) => v.voter === meId) || {}).pid || null;
      out.voted = vt.length;
      out.why = fx.why || null; out.caller = fx.caller || null;
    }
    if (h.status === "last") { out.accused = fx.accused; out.lastUntil = fx.lastUntil; }
    if (over) { out.spies = spies; out.how = fx.how; out.tally = fx.tally || {}; out.guess = fx.guess ?? null; out.accused = fx.accused || null; out.place = (SPY[fx.loc] || [])[0]; }
    return out;
  }

  if (s.variant === "treasure") {
    const isGm = me.role === "gm" || ended;
    out.players = ps.map((p) => {
      const o = base(p);
      if ((isGm || p.role === me.role) && p.lat !== null) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; }
      return o;
    });
    const clues = await q("SELECT idx, lat, lng, area, word FROM hunt_items WHERE code=$1 AND kind='clue' ORDER BY idx", [h.code]);
    out.total = clues.length;
    out.prog = {}; Object.entries(fx.prog || {}).forEach(([t, pr]) => (out.prog[t] = { n: pr.n, times: pr.times || [] }));
    if (me.role === "gm" || h.status === "lobby") out.clues = clues.map((c) => ({ idx: c.idx, text: c.area, word: me.role === "gm" || meId === h.host ? c.word : undefined, lat: c.lat || null, lng: c.lng || null }));
    if (running && me.role !== "gm") {
      const pr = (fx.prog || {})[me.role];
      if (pr && pr.n < clues.length) {
        const c = clues[(pr.off + pr.n) % clues.length];
        out.clue = { n: pr.n + 1, text: c.area };
        if (s.verify === "gps" && s.hints === "on" && fresh(me, now)) {
          const d = dist(me.lat, me.lng, c.lat, c.lng);
          out.clue.hint = d < 60 ? "burning" : d < 150 ? "hot" : d < 400 ? "warm" : "cold";
        }
      } else if (pr) out.clue = { done: true };
    }
    return out;
  }

  if (s.variant === "territory") {
    out.players = ps.map((p) => { const o = base(p); if (p.lat !== null) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; } return o; });
    const cells = h.status === "lobby" ? [] : await q("SELECT idx, lat, lng, area, taken_by FROM hunt_items WHERE code=$1 AND kind='cell'", [h.code]);
    out.cells = cells.map((c) => ({ idx: c.idx, lat: c.lat, lng: c.lng, team: c.area || null }));
    out.cellSize = fx.cell || null;
    out.score = {}; cells.forEach((c) => { if (c.area) out.score[c.area] = (out.score[c.area] || 0) + 1; });
    const mf = me.fx || {};
    out.me.cell = mf.cell || null; out.me.since = mf.since || null; out.me.contested = !!mf.contested; out.me.caps = mf.caps || 0;
    out.me.unsure = !!mf.unsure; out.me.weak = !!mf.weak;
    out.me.owner = (cells.find((c) => c.idx === mf.cell) || {}).area || null;
    out.players.forEach((o) => (o.caps = ((ps.find((p) => p.pid === o.pid) || {}).fx || {}).caps || 0));
    return out;
  }
  return null;
}

// ---------- actions only these games have ----------
export async function actionNew(b, h, s, ps, mine, isHost) {
  const code = h.code, now = Date.now(), fx = h.fx || {};
  const running = h.status === "running";

  if (s.variant === "out" && b.action === "found") {
    if (!running || now < ms(h.run_at)) throw new HttpError(409, "Seeking hasn't started");
    if (mine.role !== "hunter") throw new HttpError(409, "You're already hiding");
    const o = ps.find((p) => p.pid === fx.origin);
    if (!o) throw new HttpError(409, "The hider left the game");
    if (s.mode === "indoor") {
      if (mine.floor === null || mine.floor !== o.floor || mine.area !== o.area) throw new HttpError(400, "Not here. Keep looking 👀");
    } else {
      if (!fresh(mine, now) || !fresh(o, now)) throw new HttpError(400, "Waiting for a fresh location. Try again in a few seconds");
      if (weak(mine)) throw new HttpError(400, "Your GPS is too weak (±" + Math.round(accOf(mine)) + " m). Step into the open and try again");
      if (gap(mine, o) > 25) throw new HttpError(400, "Not here. Keep looking 👀");
    }
    await q("UPDATE hunt_players SET role='hider', caught_at=now() WHERE code=$1 AND pid=$2", [code, mine.pid]);
    return true;
  }

  if (s.variant === "assassin") {
    const mf = Object.assign({}, mine.fx || {});
    const byId = (id) => ps.find((p) => p.pid === id);
    if (b.action === "claim") {
      if (!running || mine.caught_at) throw new HttpError(409, "You're out");
      const t = byId(mf.target);
      if (!t || t.caught_at) throw new HttpError(409, "No target");
      const tf = Object.assign({}, t.fx || {}, { pending: { by: mine.pid, at: now } });
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, t.pid, JSON.stringify(tf)]);
      await notify([t.pid], { title: "🗡️ " + mine.name + " says they got you", body: "Open Assassin to confirm or deny.", url: "/?hunt=" + code, tag: "as-" + code });
      return true;
    }
    if (b.action === "deny") {
      delete mf.pending;
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid, JSON.stringify(mf)]);
      return true;
    }
    if (b.action === "confirm" || b.action === "dead") {
      if (!running || mine.caught_at) throw new HttpError(409, "You're already out");
      const killer = ps.find((p) => !p.caught_at && (p.fx || {}).target === mine.pid);
      if (!killer) throw new HttpError(409, "Nobody has you as a target");
      const r = await q("UPDATE hunt_players SET caught_at=now(), caught_by=$3, fx=$4::jsonb WHERE code=$1 AND pid=$2 AND caught_at IS NULL RETURNING pid",
        [code, mine.pid, killer.name, JSON.stringify(Object.assign({}, mf, { pending: null }))]);
      if (!r[0]) return true;
      const kf = Object.assign({}, killer.fx || {}, { target: mf.target === killer.pid ? null : mf.target, weapon: mf.weapon || (killer.fx || {}).weapon, kills: ((killer.fx || {}).kills || 0) + 1 });
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, killer.pid, JSON.stringify(kf)]);
      await notify([killer.pid], { title: "✅ Confirmed: " + mine.name + " is out", body: kf.target ? "You've got a new target. Open Assassin." : "You might be the last one standing!", url: "/?hunt=" + code, tag: "as-" + code });
      return true;
    }
  }

  if (s.variant === "treasure") {
    if (b.action === "addclue") {
      if (!isHost || h.status !== "lobby") throw new HttpError(403, "Only the host can add clues");
      const text = String(b.text || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 200);
      if (!text) throw new HttpError(400, "Write the clue first");
      const word = String(b.word || "").replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 24) || null;
      const n = (await q("SELECT COALESCE(MAX(idx), -1) + 1 AS n, COUNT(*) AS c FROM hunt_items WHERE code=$1 AND kind='clue'", [code]))[0];
      if (Number(n.c) >= 15) throw new HttpError(400, "15 clues max");
      const lat = typeof b.lat === "number" ? b.lat : 0, lng = typeof b.lng === "number" ? b.lng : 0;
      await q("INSERT INTO hunt_items (code, idx, kind, lat, lng, area, word) VALUES ($1, $2, 'clue', $3, $4, $5, $6)", [code, Number(n.n), lat, lng, text, word]);
      return true;
    }
    if (b.action === "delclue") {
      if (!isHost || h.status !== "lobby") throw new HttpError(403, "Only the host can remove clues");
      await q("DELETE FROM hunt_items WHERE code=$1 AND kind='clue' AND idx=$2", [code, Number(b.idx) | 0]);
      return true;
    }
    if (b.action === "unlock") {
      if (!running || mine.role === "gm") throw new HttpError(409, "Nothing to unlock");
      const c = await currentClue(code, fx, mine.role);
      if (!c) throw new HttpError(409, "Your team is done!");
      const norm = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      if (!c.word || norm(b.word) !== norm(c.word)) throw new HttpError(400, "That's not the code word");
      await advance(h, mine.role, mine.name);
      return true;
    }
  }

  if (s.variant === "spy") {
    const spies = fx.spies || [];
    if (b.action === "callvote") {
      if (h.status !== "running") throw new HttpError(409, "Not now");
      const r = await q(`UPDATE hunts SET status='vote', fx = fx || $2::jsonb, updated=now() WHERE code=$1 AND status='running' RETURNING code`,
        [code, JSON.stringify({ why: "called", caller: mine.name })]);
      if (r[0]) await alertRoom(h, ps, "🕵️ Spyfall: " + mine.name + " called a vote", "Vote for who you think the spy is.", mine.pid);
      return true;
    }
    if (b.action === "vote") {
      if (h.status !== "vote") throw new HttpError(409, "Voting isn't open");
      const pid = String(b.pid || "").slice(0, 64);
      if (pid === mine.pid) throw new HttpError(400, "You can't vote for yourself");
      if (!ps.some((p) => p.pid === pid)) throw new HttpError(400, "Pick a player");
      await q(`INSERT INTO hunt_votes (code, item, voter, pid) VALUES ($1, $2, $3, $4) ON CONFLICT (code, item, voter) DO UPDATE SET pid=EXCLUDED.pid`, [code, h.round, mine.pid, pid]);
      const n = (await q("SELECT COUNT(*)::int AS n FROM hunt_votes WHERE code=$1 AND item=$2", [code, h.round]))[0].n;
      if (n >= ps.length) await spyResolve(Object.assign({}, h, { status: "vote" }), ps);
      return true;
    }
    if (b.action === "spyguess") {
      if (!spies.includes(mine.pid)) throw new HttpError(403, "Only the spy can guess");
      if (h.status !== "running" && h.status !== "last") throw new HttpError(409, "Not now");
      if (h.status === "last" && fx.accused !== mine.pid) throw new HttpError(409, "Only the caught spy can guess now");
      const g = Number(b.loc);
      if (!Number.isInteger(g) || !SPY[g]) throw new HttpError(400, "Pick a place");
      await spyFinish(h, g === fx.loc ? "spies" : "players", g === fx.loc ? "guessed" : "missed", { guess: g });
      return true;
    }
  }

  if (s.variant === "photo") {
    if (b.action === "photo") {
      if (!running) throw new HttpError(409, "Time's up for photos");
      const i = Number(b.item);
      if (!Number.isInteger(i) || i < 0 || i >= (fx.items || []).length) throw new HttpError(400, "Pick an item");
      const img = String(b.img || "");
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 450000) throw new HttpError(400, "That photo didn't work, try again");
      await q(`INSERT INTO hunt_photos (code, pid, item, img) VALUES ($1, $2, $3, $4)
        ON CONFLICT (code, pid, item) DO UPDATE SET img=EXCLUDED.img, at=now()`, [code, mine.pid, i, img]);
      return true;
    }
    if (b.action === "vote") {
      if (h.status !== "vote") throw new HttpError(409, "Voting isn't open");
      const i = Number(b.item), pid = String(b.pid || "").slice(0, 64);
      if (pid === mine.pid) throw new HttpError(400, "You can't vote for yourself 😅");
      const has = await q("SELECT 1 FROM hunt_photos WHERE code=$1 AND pid=$2 AND item=$3", [code, pid, i]);
      if (!has[0]) throw new HttpError(400, "That photo isn't there");
      await q(`INSERT INTO hunt_votes (code, item, voter, pid) VALUES ($1, $2, $3, $4)
        ON CONFLICT (code, item, voter) DO UPDATE SET pid=EXCLUDED.pid`, [code, i, mine.pid, pid]);
      return true;
    }
    if (b.action === "finish") {
      if (!isHost || h.status !== "vote") throw new HttpError(403, "Only the host can finish voting");
      const { sc } = await photoScores(code);
      const top = Object.keys(sc).sort((a, b2) => sc[b2] - sc[a])[0] || "none";
      await q("UPDATE hunts SET status='ended', winner=$2, updated=now() WHERE code=$1 AND status='vote'", [code, top]);
      return true;
    }
  }
  return false;
}

// Photo galleries are fetched once (not every few seconds) because images are big.
export async function gallery(h, item, meId) {
  const rows = item === undefined || item === null
    ? await q("SELECT pid, item FROM hunt_photos WHERE code=$1 AND pid=$2", [h.code, meId])
    : await q("SELECT pid, item, img FROM hunt_photos WHERE code=$1 AND item=$2 ORDER BY at", [h.code, Number(item) | 0]);
  return { photos: rows };
}
