// Extra live games that run on the Last Seen engine (api/hunt.js):
//   out       Last One Out  – one hides, seekers get hot/cold hints, whoever finds them squeezes in; last seeker loses
//   assassin  Assassin      – secret target + silly weapon; eliminate your target, inherit theirs; last one alive wins
//   treasure  Treasure Hunt – host hides clue spots; teams race through them (GPS or code word)
//   territory Territory Wars – capture map squares by standing in them; most squares at the end wins
//   photo     Photo Hunt    – snap everything on the list, then vote for the best shots
//   spy       Spyfall       – everyone knows the secret place except the spy; ask questions, vote out the spy
//   zombie    Zombie Tag    – zombies bite humans to turn them; last humans standing (or time) wins
//   ctf       Capture the Flag – two teams, grab the other team's flag and carry it home
//   statue    Statue        – red light, green light with the motion sensor: move on green, freeze on red
//   marco     Marco Polo    – one seeker hunts by hot/cold beeps; shout MARCO and the hiders' phones answer POLO
//   potato    Hot Potato    – walk up to someone to pass the potato before its secret timer blows
import { q } from "./db.js";
import { HttpError } from "./http.js";
import { notify } from "./push.js";

const TITLE = { classic: "Last Seen", mrx: "Mr. X", out: "Last One Out", assassin: "Assassin", treasure: "Treasure Hunt", territory: "Territory Wars", photo: "Photo Hunt", spy: "Spyfall", zombie: "Zombie Tag", ctf: "Capture the Flag", potato: "Hot Potato", pichkari: "Pichkari Wars", statue: "Statue", marco: "Marco Polo" };
// Tell everyone in a game (except `skip`) via push, if they turned alerts on.
export function alertRoom(h, ps, title, body, skip) {
  return notify(ps.map((p) => p.pid).filter((id) => id !== skip), { title, body, url: "/?hunt=" + h.code, tag: "hunt-" + h.code });
}
export const titleOf = (v) => TITLE[v] || "Clueless";

export const NEW = ["out", "assassin", "treasure", "territory", "photo", "spy", "zombie", "ctf", "potato", "pichkari", "statue", "marco"];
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
  zombie: { zone: 500, mins: 15, head: 1 },
  ctf: { zone: 500, mins: 20, caps: 3, teams: 2 },
  potato: { zone: 200, mins: 15, lives: 2 },
  pichkari: { mins: 5, pkmode: "ffa", teams: 2 },
  statue: { mins: 5, lives: 3, goal: 60, lights: "player", sens: "mid" },
  marco: { zone: 200, mins: 10, head: 1 },
};
export const HOST_ROLE = { classic: "hunter", mrx: "hunter", out: "hunter", assassin: "player", treasure: "gm", territory: "t1", photo: "player", spy: "player", zombie: "human", ctf: "t1", potato: "player", pichkari: "player", statue: "caller", marco: "marco" };
// How close you need to be (metres, after allowing for part of the GPS error).
const BITE_M = 15, FLAG_M = 15, TAG_M = 15, PASS_M = 15, HOME_M = 20, SENSE_M = 150, SEE_M = 120, FOUND_M = 15, SHOUT_MS = 20000;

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
const teamsOf = (s) => TEAMS.slice(0, s.variant === "ctf" || s.variant === "pichkari" ? 2 : s.teams);
const pkTeams = (s) => s.variant === "pichkari" && s.pkmode === "teams";
const nearP = (a, b, m, now) => a && b && fresh(a, now) && fresh(b, now) && !weak(a) && !weak(b) && gap(a, b) <= m;
const nearPt = (a, lat, lng, m, now) => a && lat != null && fresh(a, now) && !weak(a) && dist(a.lat, a.lng, lat, lng) - Math.min(20, accOf(a)) <= m;
// Save a game's shared state only if nobody else changed it first (two phones acting at once).
async function setFx(h, fx) {
  const r = await q("UPDATE hunts SET fx=$2::jsonb, updated=now() WHERE code=$1 AND fx=$3::jsonb RETURNING *", [h.code, JSON.stringify(fx), JSON.stringify(h.fx || {})]);
  if (r[0]) h.fx = r[0].fx;
  return !!r[0];
}
// Statue: the lights are a list of [time, "g" | "r"]. Phones share the server clock, so everyone flips together.
const lightAt = (L, t) => { let c = null; for (const x of L || []) { if (x[0] > t) break; c = x; } return c; };
function autoLights(from, until) {
  const L = []; let t = from, g = true;
  while (t < until) { L.push([Math.round(t), g ? "g" : "r"]); t += g ? 3000 + Math.random() * 4500 : 2500 + Math.random() * 2500; g = !g; }
  return L;
}
// Most steps you could have walked so far: about 4 a second, only while it was green.
function maxSteps(L, now) {
  let ms = 0;
  (L || []).forEach((x, i) => { if (x[1] === "g" && x[0] < now) ms += Math.min(now, L[i + 1] ? L[i + 1][0] : now) - x[0]; });
  return Math.ceil(ms / 250) + 2;
}
const fuse = () => 45000 + Math.floor(Math.random() * 45000);

// ---------- lobby helpers ----------
export function joinRole(s, ps) {
  if (s.variant === "pichkari" && !pkTeams(s)) return "player";
  if (s.variant === "statue") return "runner";
  if (s.variant === "marco") return "polo";
  if (s.variant === "zombie") return "human";
  if (s.variant === "potato") return "player";
  if (s.variant === "mrx" || s.variant === "out") return "hunter";
  if (s.variant === "assassin" || s.variant === "photo" || s.variant === "spy") return "player";
  if (s.variant === "treasure" || s.variant === "territory" || s.variant === "ctf" || pkTeams(s)) {
    const T = teamsOf(s), n = (t) => ps.filter((p) => p.role === t).length;
    return T.reduce((a, b) => (n(b) < n(a) ? b : a), T[0]);
  }
  return "hider";
}
export function validRole(s, role) {
  if (s.variant === "statue") return s.lights === "player" ? (role === "caller" ? "caller" : "runner") : null;
  if (s.variant === "marco") return role === "marco" ? "marco" : "polo";
  if (s.variant === "pichkari") return pkTeams(s) ? (teamsOf(s).includes(role) ? role : null) : s.pkmode === "boss" ? (role === "boss" ? "boss" : "player") : null;
  if (s.variant === "zombie") return role === "zombie" ? "zombie" : "human";
  if (s.variant === "potato") return null;
  if (s.variant === "treasure" || s.variant === "territory" || s.variant === "ctf") return teamsOf(s).includes(role) ? role : null;
  if (s.variant === "assassin" || s.variant === "photo" || s.variant === "spy") return null;
  return role === "hunter" ? "hunter" : "hider";
}
export async function shuffleRoles(code, s, ps, host) {
  const ids = shuffle(ps.map((p) => p.pid));
  if (s.variant === "zombie") {
    for (let i = 0; i < ids.length; i++) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, ids[i], i === 0 ? "zombie" : "human"]);
    return true;
  }
  if (s.variant === "potato") return true;
  if (s.variant === "statue" || s.variant === "marco") {
    const one = s.variant === "marco" ? "marco" : s.lights === "player" ? "caller" : "runner", rest = s.variant === "marco" ? "polo" : "runner";
    for (let i = 0; i < ids.length; i++) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, ids[i], i === 0 ? one : rest]);
    return true;
  }
  if (s.variant === "pichkari" && !pkTeams(s)) {
    for (let i = 0; i < ids.length; i++) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, ids[i], s.pkmode === "boss" && i === 0 ? "boss" : "player"]);
    return true;
  }
  if (s.variant === "treasure" || s.variant === "territory" || s.variant === "ctf" || pkTeams(s)) {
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
  if (s.variant === "statue") {
    if (s.lights !== "player") await q("UPDATE hunt_players SET role='runner' WHERE code=$1", [code]);
    else await q(`UPDATE hunt_players SET role='caller' WHERE code=$1 AND pid=(SELECT host FROM hunts WHERE code=$1)
      AND NOT EXISTS (SELECT 1 FROM hunt_players WHERE code=$1 AND role='caller')`, [code]);
    return;
  }
  if (s.variant === "pichkari") {
    if (pkTeams(s)) {
      const ps = await q("SELECT pid, role FROM hunt_players WHERE code=$1 ORDER BY seen", [code]);
      let n1 = ps.filter((p) => p.role === "t1").length, n2 = ps.filter((p) => p.role === "t2").length;
      for (const p of ps) if (p.role !== "t1" && p.role !== "t2") {
        const t = n1 <= n2 ? "t1" : "t2"; if (t === "t1") n1++; else n2++;
        await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, p.pid, t]);
      }
    } else await q(`UPDATE hunt_players SET role='player' WHERE code=$1 AND role <> 'player'${s.pkmode === "boss" ? " AND role <> 'boss'" : ""}`, [code]);
    return;
  }
  if (s.variant === "treasure" || s.variant === "territory" || s.variant === "ctf")
    await q("UPDATE hunt_players SET role='t1' WHERE code=$1 AND role LIKE 't%' AND role <> ALL($2::text[])", [code, teamsOf(s)]);
}

// Pichkari Wars: a soaked player comes back with full colour after a few seconds.
async function pkRespawn(code, pid) {
  await q(`UPDATE hunt_players SET fx = fx || jsonb_build_object('hp', COALESCE((fx->>'max')::int, 100), 'respawn', 0)
     WHERE code=$1 AND pid=$2 AND caught_at IS NULL AND COALESCE((fx->>'respawn')::bigint, 0) > 0 AND COALESCE((fx->>'respawn')::bigint, 0) <= $3::bigint`, [code, pid, Date.now()]);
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
  if (s.variant === "zombie") {
    let zs = ps.filter((p) => p.role === "zombie").map((p) => p.pid);
    if (!zs.length) zs = [shuffle(players)[0]];
    if (zs.length >= ps.length) throw new HttpError(400, "Leave at least 1 human!");
    for (const p of ps) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, p.pid, zs.includes(p.pid) ? "zombie" : "human"]);
    await setRun(s.head, s.mins, { first: zs });
    return;
  }
  if (s.variant === "ctf") {
    const T = teamsOf(s);
    if (T.some((t) => !ps.some((p) => p.role === t))) throw new HttpError(400, "Both teams need at least 1 player");
    const off = (m, a) => [lat + (m * Math.cos(a)) / 111320, lng + (m * Math.sin(a)) / (111320 * Math.cos((lat * Math.PI) / 180))];
    const d = s.zone * 0.45, [aLat, aLng] = off(d, -Math.PI / 2), [bLat, bLng] = off(d, Math.PI / 2);
    await setRun(1, s.mins, { flags: { t1: { lat: aLat, lng: aLng, by: null }, t2: { lat: bLat, lng: bLng, by: null } }, score: { t1: 0, t2: 0 }, log: [] });
    return;
  }
  if (s.variant === "statue") {
    const call = s.lights === "player";
    let caller = null;
    if (call) {
      const cs = ps.filter((p) => p.role === "caller");
      if (cs.length !== 1) throw new HttpError(400, cs.length ? "Only 1 caller. Tap the others to make them players" : "Tap a player to make them the caller");
      caller = cs[0].pid;
    }
    const runners = players.filter((p) => p !== caller);
    if (!runners.length) throw new HttpError(400, "You need at least 1 player besides the caller");
    for (const p of ps) await q("UPDATE hunt_players SET role=$3, fx=$4::jsonb WHERE code=$1 AND pid=$2", [code, p.pid, p.pid === caller ? "caller" : "runner", JSON.stringify({ lives: s.lives, steps: 0, ready: !!(p.fx || {}).ready })]);
    const from = Date.now() + 10000;
    await setRun(10 / 60, s.mins, { caller, n: runners.length, lights: call ? [[from, "g"]] : autoLights(from, from + s.mins * 60000), log: [] });
    return;
  }
  if (s.variant === "marco") {
    if (ps.filter((p) => p.role === "marco").length !== 1) throw new HttpError(400, "Tap one player to make them Marco");
    await setRun(s.head, s.mins, { shoutAt: 0, last: null });
    return;
  }
  if (s.variant === "potato") {
    if (ps.length < 2) throw new HttpError(400, "Hot Potato needs at least 2 players");
    for (const p of ps) await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, p.pid, JSON.stringify({ lives: s.lives })]);
    await setRun(0, s.mins, { holder: shuffle(players)[0], from: null, boomAt: Date.now() + 30000 + fuse(), booms: [] });
    return;
  }
  if (s.variant === "pichkari") {
    let boss = null;
    if (pkTeams(s) && teamsOf(s).some((t) => !ps.some((p) => p.role === t))) throw new HttpError(400, "Both teams need at least 1 player");
    if (s.pkmode === "boss") {
      if (ps.length < 3) throw new HttpError(400, "Boss mode needs at least 3 players");
      const bs = ps.filter((p) => p.role === "boss");
      boss = bs.length === 1 ? bs[0].pid : shuffle(players)[0];
      for (const p of ps) await q("UPDATE hunt_players SET role=$3 WHERE code=$1 AND pid=$2", [code, p.pid, p.pid === boss ? "boss" : "player"]);
    }
    const bossHp = Math.max(300, 150 * (ps.length - 1));
    for (const p of ps) {
      const max = p.pid === boss ? bossHp : 100;
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, p.pid, JSON.stringify({ hp: max, max, pts: 0, hits: 0, kos: 0, deaths: 0, respawn: 0, lastShot: 0 })]);
    }
    await setRun(10 / 60, s.mins, { log: [], score: { t1: 0, t2: 0 }, boss });
    return;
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
  if (s.variant === "ctf" && TEAMS.includes(mine.role) && fresh(mine, now) && now >= ms(h.run_at)) {
    const F = fx.flags || {}, home = F[mine.role], enemy = mine.role === "t1" ? "t2" : "t1";
    const pf = Object.assign({}, mine.fx || {});
    if (pf.jail && home && nearPt(mine, home.lat, home.lng, HOME_M, now)) {
      delete pf.jail;
      await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid, JSON.stringify(pf)]);
    }
    if (F[enemy] && F[enemy].by === mine.pid && home && nearPt(mine, home.lat, home.lng, HOME_M, now)) {
      const nf = JSON.parse(JSON.stringify(fx));
      nf.flags[enemy].by = null;
      nf.score[mine.role] = (nf.score[mine.role] || 0) + 1;
      nf.log = [...(nf.log || []), { t: "cap", by: mine.name, team: mine.role, at: now }].slice(-12);
      if (await setFx(h, nf)) {
        pf.caps = (pf.caps || 0) + 1;
        await q("UPDATE hunt_players SET fx=$3::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid, JSON.stringify(pf)]);
      }
    }
    return;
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
  } else if (s.variant === "zombie") {
    const humans = ps.filter((p) => p.role === "human");
    if (!humans.length) winner = "zombies";
    else if (timeUp || force) winner = "humans";
  } else if (s.variant === "ctf") {
    const sc = fx.score || {};
    const top = TEAMS.slice(0, 2).sort((a, b) => (sc[b] || 0) - (sc[a] || 0));
    if ((sc[top[0]] || 0) >= s.caps) winner = top[0];
    else if (timeUp || force) winner = (sc.t1 || 0) === (sc.t2 || 0) ? "tie" : top[0];
  } else if (s.variant === "potato") {
    let alive = ps.filter((p) => !p.caught_at);
    if (fx.holder && now >= (fx.boomAt || Infinity) && alive.length > 1) {
      const hp = ps.find((p) => p.pid === fx.holder);
      const nf = Object.assign({}, fx, { booms: [...(fx.booms || []), { pid: fx.holder, name: hp ? hp.name : "?", at: now }].slice(-12) });
      const left = hp ? Math.max(0, ((hp.fx || {}).lives ?? s.lives) - 1) : 0;
      const rest = alive.filter((p) => p.pid !== fx.holder);
      const pool = left > 0 ? alive : rest;
      nf.holder = pool.length ? pool[Math.floor(Math.random() * pool.length)].pid : null;
      nf.from = null; nf.boomAt = now + 10000 + fuse();
      if (await setFx(h, nf)) {
        if (hp) await q(`UPDATE hunt_players SET fx = fx || $3::jsonb${left > 0 ? "" : ", caught_at=now()"} WHERE code=$1 AND pid=$2`, [h.code, hp.pid, JSON.stringify({ lives: left })]);
        if (hp && left <= 0) alive = rest;
        await alertRoom(h, ps, "💥 BOOM! " + (hp ? hp.name : "Someone") + " was holding the potato", nf.holder ? "The potato has a new holder. Run!" : "", null);
      }
      fx.holder = h.fx.holder; fx.booms = h.fx.booms; fx.boomAt = h.fx.boomAt;
    }
    if (alive.length <= 1) winner = alive[0] ? alive[0].pid : "none";
    else if (timeUp || force) {
      const fresh2 = await q("SELECT pid, fx FROM hunt_players WHERE code=$1 AND caught_at IS NULL", [h.code]);
      winner = fresh2.sort((a, b) => ((b.fx || {}).lives || 0) - ((a.fx || {}).lives || 0))[0].pid;
    }
  } else if (s.variant === "statue") {
    const R = ps.filter((p) => p.pid !== fx.caller), St = (p) => (p.fx || {}).steps || 0, alive = R.filter((p) => !p.caught_at);
    const home = R.filter((p) => St(p) >= s.goal).sort((a, b) => ((a.fx || {}).doneAt || 0) - ((b.fx || {}).doneAt || 0))[0];
    if (home) winner = home.pid;
    else if (!alive.length) winner = fx.caller && ps.some((p) => p.pid === fx.caller) ? fx.caller : "none";
    else if (alive.length === 1 && (fx.n || 1) > 1) winner = alive[0].pid;
    else if (timeUp || force) { const o = alive.slice().sort((a, b) => St(b) - St(a)); winner = St(o[0]) > 0 && !(o[1] && St(o[1]) === St(o[0])) ? o[0].pid : "tie"; }
  } else if (s.variant === "marco") {
    const H = ps.filter((p) => p.role === "polo"), left = H.filter((p) => !p.caught_at);
    if (!ps.some((p) => p.role === "marco")) winner = "polos";
    else if (!left.length) { winner = "marco"; fx.last = (H.slice().sort((a, b) => ms(b.caught_at) - ms(a.caught_at))[0] || {}).pid || null; }
    else if (timeUp || force) winner = "polos";
  } else if (s.variant === "pichkari") {
    for (const p of ps) { const f = p.fx || {}; if (!p.caught_at && f.respawn && now >= f.respawn) await pkRespawn(h.code, p.pid); }
    const P = (p) => p.fx || {}, alive = ps.filter((p) => !p.caught_at);
    if (s.pkmode === "last") {
      if (alive.length <= 1) winner = alive[0] ? alive[0].pid : "none";
      else if (timeUp || force) winner = alive.slice().sort((a, b) => (P(b).hp || 0) - (P(a).hp || 0) || (P(b).pts || 0) - (P(a).pts || 0))[0].pid;
    } else if (s.pkmode === "boss") {
      const boss = ps.find((p) => p.role === "boss");
      if (!boss || boss.caught_at) winner = "players";
      else if (timeUp || force) winner = "boss";
    } else if (s.pkmode === "teams") {
      if (timeUp || force) { const sc = fx.score || {}; winner = (sc.t1 || 0) === (sc.t2 || 0) ? "tie" : (sc.t1 || 0) > (sc.t2 || 0) ? "t1" : "t2"; }
    } else if (timeUp || force) winner = ps.slice().sort((a, b) => (P(b).pts || 0) - (P(a).pts || 0) || (P(b).kos || 0) - (P(a).kos || 0))[0].pid;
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

  if (s.variant === "zombie") {
    const meZ = me.role === "zombie", hunting = running && now >= ms(h.run_at);
    let danger = null;
    out.players = ps.map((p) => {
      const o = base(p);
      if (p.lat === null) return o;
      const d = p.pid !== meId && fresh(p, now) && fresh(me, now) ? dist(me.lat, me.lng, p.lat, p.lng) : null;
      const show = p.pid === meId || ended || !running || p.role === "zombie" || !meZ || (d !== null && d <= SENSE_M);
      if (show) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; }
      if (!meZ && p.role === "zombie" && d !== null && hunting && (danger === null || d < danger)) danger = Math.round(d);
      return o;
    });
    out.me.zombie = meZ; out.danger = danger; out.sense = SENSE_M;
    out.catchable = meZ && hunting ? ps.filter((p) => p.role === "human" && nearP(me, p, BITE_M, now)).map((p) => p.pid) : [];
    out.first = fx.first || [];
    return out;
  }

  if (s.variant === "ctf") {
    const mine = me.role, enemy = mine === "t1" ? "t2" : "t1", F = fx.flags || {};
    out.players = ps.map((p) => {
      const o = base(p);
      o.carrying = Object.keys(F).find((t) => F[t] && F[t].by === p.pid) || null;
      o.jail = !!(p.fx || {}).jail; o.caps = (p.fx || {}).caps || 0;
      if (p.lat !== null) {
        const close = fresh(p, now) && fresh(me, now) && dist(me.lat, me.lng, p.lat, p.lng) <= SEE_M;
        if (p.pid === meId || p.role === mine || ended || !running || close || o.carrying) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; }
      }
      return o;
    });
    out.flags = {}; Object.keys(F).forEach((t) => (out.flags[t] = { lat: F[t].lat, lng: F[t].lng, by: F[t].by || null, byName: F[t].by ? (ps.find((p) => p.pid === F[t].by) || {}).name || null : null }));
    out.score = fx.score || {}; out.log = (fx.log || []).slice(-5);
    out.me.jail = !!(me.fx || {}).jail; out.me.caps = (me.fx || {}).caps || 0;
    out.me.carrying = F[enemy] && F[enemy].by === meId;
    const go = running && now >= ms(h.run_at);
    out.me.canGrab = go && !out.me.jail && F[enemy] && !F[enemy].by && nearPt(me, F[enemy].lat, F[enemy].lng, FLAG_M, now);
    out.me.homeD = F[mine] && fresh(me, now) ? Math.round(dist(me.lat, me.lng, F[mine].lat, F[mine].lng)) : null;
    out.me.flagD = F[enemy] && fresh(me, now) ? Math.round(dist(me.lat, me.lng, F[enemy].lat, F[enemy].lng)) : null;
    const carrier = F[mine] && F[mine].by ? ps.find((p) => p.pid === F[mine].by) : null;
    out.catchable = go && carrier && nearP(me, carrier, TAG_M, now) ? [carrier.pid] : [];
    return out;
  }

  if (s.variant === "potato") {
    out.players = ps.map((p) => { const o = base(p); o.lives = (p.fx || {}).lives ?? s.lives; if (p.lat !== null) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; } return o; });
    out.holder = fx.holder || null; out.from = fx.from || null; out.booms = (fx.booms || []).slice(-5);
    out.me.lives = (me.fx || {}).lives ?? s.lives; out.me.holding = fx.holder === meId && running;
    out.catchable = out.me.holding ? ps.filter((p) => p.pid !== meId && !p.caught_at && p.pid !== fx.from && nearP(me, p, PASS_M, now)).map((p) => p.pid) : [];
    out.near = out.me.holding ? ps.filter((p) => p.pid !== meId && !p.caught_at && fresh(p, now) && fresh(me, now)).map((p) => ({ pid: p.pid, d: Math.round(dist(me.lat, me.lng, p.lat, p.lng)) })).sort((a, b) => a.d - b.d).slice(0, 3) : [];
    return out;
  }

  if (s.variant === "statue") {
    const f = me.fx || {};
    out.players = ps.map((p) => Object.assign(base(p), { steps: Math.min(s.goal, (p.fx || {}).steps || 0), lives: (p.fx || {}).lives ?? s.lives, ready: !!(p.fx || {}).ready }));
    out.me.steps = f.steps || 0; out.me.lives = f.lives ?? s.lives; out.me.ready = !!f.ready;
    out.caller = fx.caller || null;
    // Send only what's just happened and the very next flip, so nobody can read the whole pattern ahead.
    const L = fx.lights || [], i = L.findIndex((x) => x[0] > now);
    out.lights = i < 0 ? L.slice(-2) : L.slice(Math.max(0, i - 1), i + 2);
    out.log = (fx.log || []).slice(-5);
    return out;
  }
  if (s.variant === "marco") {
    const mM = me.role === "marco", hunting = running && now >= ms(h.run_at), H = ps.filter((p) => p.role === "polo" && !p.caught_at);
    const M = ps.find((p) => p.role === "marco");
    out.players = ps.map((p) => {
      const o = base(p);
      if (p.lat !== null && (p.pid === meId || ended || !running)) { o.lat = p.lat; o.lng = p.lng; o.at = p.at; o.live = true; }
      return o;
    });
    out.left = H.length; out.shoutAt = fx.shoutAt || 0; out.last = fx.last || null;
    if (mM && hunting) {
      const D = H.filter((p) => fresh(p, now) && fresh(me, now)).map((p) => dist(me.lat, me.lng, p.lat, p.lng)), d = D.length ? Math.min(...D) : null;
      out.heat = d === null ? null : d <= 20 ? 5 : d <= 40 ? 4 : d <= 70 ? 3 : d <= 120 ? 2 : d <= 200 ? 1 : 0;
      out.catchable = H.filter((p) => nearP(me, p, FOUND_M, now)).map((p) => p.pid);
    } else out.catchable = [];
    if (!mM && hunting && !me.caught_at && M && fresh(M, now) && fresh(me, now)) out.danger = Math.round(dist(me.lat, me.lng, M.lat, M.lng));
    return out;
  }
  if (s.variant === "pichkari") {
    const sigs = await q("SELECT pid, extract(epoch from at) * 1000 AS v FROM hunt_sigs WHERE code=$1", [h.code]);
    const sv = {}; sigs.forEach((r) => (sv[r.pid] = Math.round(+r.v)));
    const pk = (p) => {
      const f = p.fx || {}, resp = !p.caught_at && f.respawn > now;
      return { hp: resp ? 0 : f.respawn > 0 && !p.caught_at ? f.max || 100 : f.hp == null ? 100 : f.hp, max: f.max || 100, pts: f.pts || 0, hits: f.hits || 0, kos: f.kos || 0, deaths: f.deaths || 0, respawnAt: resp ? f.respawn : 0 };
    };
    out.players = ps.map((p) => Object.assign(base(p), pk(p), { sig: sv[p.pid] || 0 }));
    Object.assign(out.me, pk(me), { sig: sv[meId] || 0 });
    const nm = (id) => (ps.find((p) => p.pid === id) || {}).name || "Someone";
    out.log = (fx.log || []).slice(-15).map((l) => Object.assign({}, l, { byName: nm(l.by), toName: nm(l.to) }));
    out.score = fx.score || { t1: 0, t2: 0 };
    out.sigv = Object.keys(sv).sort().map((k) => k + ":" + sv[k]).join(",");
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

  if (s.variant === "zombie" && b.action === "bite") {
    if (!running || now < ms(h.run_at)) throw new HttpError(409, "The humans still have their head start");
    if (mine.role !== "zombie") throw new HttpError(403, "Only zombies bite 🧟");
    const t = ps.find((p) => p.pid === String(b.pid || ""));
    if (!t || t.role !== "human") throw new HttpError(409, "They're already a zombie");
    if (weak(mine)) throw new HttpError(400, "Your GPS is too weak (±" + Math.round(accOf(mine)) + " m). Step into the open");
    if (!nearP(mine, t, BITE_M, now)) throw new HttpError(400, "Too far. Get closer!");
    const r = await q("UPDATE hunt_players SET role='zombie', caught_at=now(), caught_by=$3 WHERE code=$1 AND pid=$2 AND role='human' RETURNING pid", [code, t.pid, mine.name]);
    if (r[0]) await notify([t.pid], { title: "🧟 " + mine.name + " bit you!", body: "You're a zombie now. Go get the humans.", url: "/?hunt=" + code, tag: "zb-" + code });
    return true;
  }

  if (s.variant === "ctf") {
    const T = mine.role, E = T === "t1" ? "t2" : "t1", F = fx.flags || {};
    if (b.action === "flag") {
      if (!running || now < ms(h.run_at)) throw new HttpError(409, "Wait for the game to start");
      if ((mine.fx || {}).jail) throw new HttpError(409, "You were tagged. Touch your own base first");
      if (!F[E] || F[E].by) throw new HttpError(409, "Someone already has that flag");
      if (!nearPt(mine, F[E].lat, F[E].lng, FLAG_M, now)) throw new HttpError(400, "Get to their flag first");
      const nf = JSON.parse(JSON.stringify(fx)); nf.flags[E].by = mine.pid;
      nf.log = [...(nf.log || []), { t: "grab", by: mine.name, team: T, at: now }].slice(-12);
      if (!(await setFx(h, nf))) throw new HttpError(409, "Too slow! Try again");
      await alertRoom(h, ps.filter((p) => p.role === E), "🚩 " + mine.name + " grabbed your flag!", "Tag them before they get home.", mine.pid);
      return true;
    }
    if (b.action === "tag") {
      if (!running) throw new HttpError(409, "Not now");
      const c = F[T] && F[T].by ? ps.find((p) => p.pid === F[T].by) : null;
      if (!c || c.pid !== String(b.pid || "")) throw new HttpError(409, "They're not carrying your flag");
      if (!nearP(mine, c, TAG_M, now)) throw new HttpError(400, "Too far. Get closer!");
      const nf = JSON.parse(JSON.stringify(fx)); nf.flags[T].by = null;
      nf.log = [...(nf.log || []), { t: "tag", by: mine.name, who: c.name, team: T, at: now }].slice(-12);
      if (!(await setFx(h, nf))) throw new HttpError(409, "Too slow! Try again");
      await q("UPDATE hunt_players SET fx = fx || '{\"jail\":true}'::jsonb WHERE code=$1 AND pid=$2", [code, c.pid]);
      await notify([c.pid], { title: "🚨 " + mine.name + " tagged you", body: "The flag went back. Touch your base to play again.", url: "/?hunt=" + code, tag: "ctf-" + code });
      return true;
    }
  }

  if (s.variant === "pichkari" && b.action === "sig") {
    if (h.status === "ended") throw new HttpError(409, "The game is over");
    const sig = b.sig || {}, ok = (a, n, lo, hi) => Array.isArray(a) && a.length <= n && a.every((x) => Number.isFinite(x) && x >= lo && x <= hi);
    if (!ok(sig.c, 128, 0, 1) || (sig.f != null && !ok(sig.f, 1100, -128, 127)) || (sig.b != null && !ok(sig.b, 1100, -128, 127))) throw new HttpError(400, "That photo didn't work. Try again");
    const thumb = typeof b.thumb === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.thumb) && b.thumb.length < 20000 ? b.thumb : null;
    if (!thumb) throw new HttpError(400, "That photo didn't work. Try again");
    await q(`INSERT INTO hunt_sigs (code, pid, sig, thumb, at) VALUES ($1, $2, $3::jsonb, $4, now())
             ON CONFLICT (code, pid) DO UPDATE SET sig = EXCLUDED.sig, thumb = EXCLUDED.thumb, at = now()`,
      [code, mine.pid, JSON.stringify({ c: sig.c, f: sig.f || null, b: sig.b || null }), thumb]);
    return true;
  }
  if (s.variant === "pichkari" && b.action === "sigs") {
    const rows = await q("SELECT pid, sig, thumb FROM hunt_sigs WHERE code=$1", [code]);
    const inRoom = new Set(ps.map((p) => p.pid));
    return { raw: { sigs: rows.filter((r) => inRoom.has(r.pid)).map((r) => ({ pid: r.pid, sig: r.sig, thumb: r.thumb })) } };
  }
  if (s.variant === "pichkari" && b.action === "splash") {
    if (!running || now < ms(h.run_at)) throw new HttpError(409, "Wait for the game to start");
    const t = ps.find((p) => p.pid === String(b.pid || ""));
    if (!t || t.pid === mine.pid) throw new HttpError(400, "Nobody there");
    const mf = mine.fx || {}, tf = t.fx || {};
    if (mine.caught_at) throw new HttpError(409, "You're out. Cheer from the side!");
    if (mf.respawn > now) throw new HttpError(409, "You're soaked! Wait to get back in");
    if (t.caught_at) throw new HttpError(409, t.name + " is already out");
    if (tf.respawn > now) throw new HttpError(409, t.name + " is already soaked. Find someone else!");
    if (pkTeams(s) && t.role === mine.role) throw new HttpError(409, t.name + " is on your team! 🙅");
    if (s.pkmode === "boss" && mine.role !== "boss" && t.role !== "boss") throw new HttpError(409, "Splash the boss, not your teammate! 🙅");
    const shot = await q(`UPDATE hunt_players SET fx = fx || jsonb_build_object('lastShot', $3::bigint)
        WHERE code=$1 AND pid=$2 AND COALESCE((fx->>'lastShot')::bigint, 0) <= $4::bigint RETURNING pid`, [code, mine.pid, now, now - 650]);
    if (!shot[0]) throw new HttpError(429, "Tank refilling…");
    if (tf.respawn && now >= tf.respawn) await pkRespawn(code, t.pid);
    const dmg = 25;
    const hit = (await q(`UPDATE hunt_players SET fx = fx || jsonb_build_object('hp', GREATEST(0, COALESCE((fx->>'hp')::int, 100) - $3::int))
        WHERE code=$1 AND pid=$2 AND caught_at IS NULL AND COALESCE((fx->>'hp')::int, 100) > 0 AND COALESCE((fx->>'respawn')::bigint, 0) <= $4::bigint RETURNING fx`,
      [code, t.pid, dmg, now]))[0];
    if (!hit) throw new HttpError(409, t.name + " is already soaked");
    const ko = (hit.fx.hp || 0) <= 0;
    if (ko) {
      const noRespawn = s.pkmode === "last" || (s.pkmode === "boss" && t.role === "boss");
      if (noRespawn) await q("UPDATE hunt_players SET caught_at=now(), caught_by=$3, fx = fx || jsonb_build_object('deaths', COALESCE((fx->>'deaths')::int, 0) + 1) WHERE code=$1 AND pid=$2", [code, t.pid, mine.name]);
      else await q("UPDATE hunt_players SET fx = fx || jsonb_build_object('respawn', $3::bigint, 'deaths', COALESCE((fx->>'deaths')::int, 0) + 1) WHERE code=$1 AND pid=$2", [code, t.pid, now + 6000]);
    }
    const pts = ko ? 4 : 1;
    await q(`UPDATE hunt_players SET fx = fx || jsonb_build_object('pts', COALESCE((fx->>'pts')::int, 0) + $3::int, 'hits', COALESCE((fx->>'hits')::int, 0) + 1,
        'kos', COALESCE((fx->>'kos')::int, 0) + $4::int) WHERE code=$1 AND pid=$2`, [code, mine.pid, pts, ko ? 1 : 0]);
    const entry = { by: mine.pid, to: t.pid, ko, at: now, c: Math.floor(Math.random() * 6) };
    await q(`UPDATE hunts SET fx = jsonb_set(jsonb_set(fx, '{log}', COALESCE(fx->'log', '[]'::jsonb) || $2::jsonb), '{score}',
        COALESCE(fx->'score', '{}'::jsonb) || jsonb_build_object($3::text, COALESCE((fx->'score'->>$3)::int, 0) + $4::int)), updated=now() WHERE code=$1`,
      [code, JSON.stringify([entry]), pkTeams(s) ? mine.role : "x", pts]);
    await q(`UPDATE hunts SET fx = jsonb_set(fx, '{log}', (SELECT COALESCE(jsonb_agg(e ORDER BY i), '[]'::jsonb)
        FROM (SELECT e, i FROM jsonb_array_elements(fx->'log') WITH ORDINALITY AS t(e, i) ORDER BY i DESC LIMIT 30) z)) WHERE code=$1 AND jsonb_array_length(fx->'log') > 40`, [code]);
    return true;
  }
  if (s.variant === "statue") {
    if (b.action === "ready") {
      await q("UPDATE hunt_players SET fx = COALESCE(fx, '{}'::jsonb) || '{\"ready\":true}'::jsonb WHERE code=$1 AND pid=$2", [code, mine.pid]);
      return true;
    }
    if (b.action === "light") {
      if (!running || now < ms(h.run_at)) throw new HttpError(409, "Wait for the game to start");
      if (fx.caller !== mine.pid) throw new HttpError(403, "Only the caller controls the light");
      const c = b.color === "r" ? "r" : "g", L = fx.lights || [], last = L[L.length - 1];
      if (last && last[1] === c) return true;
      if (last && now - last[0] < 1000) throw new HttpError(409, "Too fast! Hold it a second");
      if (!(await setFx(h, Object.assign({}, fx, { lights: [...L, [now + 700, c]].slice(-400) })))) throw new HttpError(409, "Try again");
      return true;
    }
    if (b.action === "steps") {
      if (!running || now < ms(h.run_at) || mine.role !== "runner" || mine.caught_at) return true;
      const n = Math.min(Math.max(0, Math.floor(Number(b.n)) || 0), maxSteps(fx.lights, now), s.goal);
      await q(`UPDATE hunt_players SET seen=now(), fx = fx || jsonb_build_object('steps', $3::int) || (CASE WHEN $3::int >= $4::int THEN jsonb_build_object('doneAt', $5::bigint) ELSE '{}'::jsonb END)
        WHERE code=$1 AND pid=$2 AND caught_at IS NULL AND COALESCE((fx->>'steps')::int, 0) < $3::int`, [code, mine.pid, n, s.goal, now]);
      return true;
    }
    if (b.action === "moved") {
      if (!running || mine.role !== "runner" || mine.caught_at) return true;
      const L = fx.lights || [], at = Math.min(now, Math.max(now - 6000, Number(b.at) || now)), red = lightAt(L, at);
      if (!red || red[1] !== "r") return true;
      // One life per red light, however much you wobble.
      const r = (await q(`UPDATE hunt_players SET fx = fx || jsonb_build_object('lives', GREATEST(0, COALESCE((fx->>'lives')::int, 1) - 1), 'lastRed', $3::bigint)
        WHERE code=$1 AND pid=$2 AND caught_at IS NULL AND COALESCE((fx->>'lastRed')::bigint, 0) < $3::bigint RETURNING fx`, [code, mine.pid, red[0]]))[0];
      if (!r) return true;
      const gone = (r.fx.lives || 0) <= 0;
      if (gone) await q("UPDATE hunt_players SET caught_at=now() WHERE code=$1 AND pid=$2", [code, mine.pid]);
      await q(`UPDATE hunts SET fx = jsonb_set(fx, '{log}', COALESCE(fx->'log', '[]'::jsonb) || $2::jsonb), updated=now() WHERE code=$1`, [code, JSON.stringify([{ pid: mine.pid, name: mine.name, out: gone, at: now }])]);
      return true;
    }
  }

  if (s.variant === "marco") {
    if (b.action === "shout") {
      if (!running || now < ms(h.run_at)) throw new HttpError(409, "Let them hide first");
      if (mine.role !== "marco") throw new HttpError(403, "Only Marco shouts");
      if (now - (fx.shoutAt || 0) < SHOUT_MS) throw new HttpError(409, "Catch your breath! " + Math.ceil((SHOUT_MS - (now - fx.shoutAt)) / 1000) + " sec");
      await setFx(h, Object.assign({}, fx, { shoutAt: now }));
      return true;
    }
    if (b.action === "tagged") {
      if (!running || now < ms(h.run_at)) throw new HttpError(409, "Let them hide first");
      if (mine.role !== "marco") throw new HttpError(403, "Only Marco can find people");
      const t = ps.find((p) => p.pid === String(b.pid || ""));
      if (!t || t.role !== "polo" || t.caught_at) throw new HttpError(409, "You already found them");
      if (weak(mine)) throw new HttpError(400, "Your GPS is too weak (±" + Math.round(accOf(mine)) + " m). Step into the open");
      if (!nearP(mine, t, FOUND_M, now)) throw new HttpError(400, "Too far. Get closer!");
      const r = await q("UPDATE hunt_players SET caught_at=now(), caught_by=$3 WHERE code=$1 AND pid=$2 AND caught_at IS NULL RETURNING pid", [code, t.pid, mine.name]);
      if (r[0]) await notify([t.pid], { title: "🙈 " + mine.name + " found you!", body: "You're out this round.", url: "/?hunt=" + code, tag: "mp-" + code });
      return true;
    }
  }

  if (s.variant === "potato" && b.action === "pass") {
    if (!running) throw new HttpError(409, "Not now");
    if (fx.holder !== mine.pid) throw new HttpError(409, "You don't have the potato");
    const t = ps.find((p) => p.pid === String(b.pid || ""));
    if (!t || t.caught_at) throw new HttpError(409, "They're out");
    if (t.pid === fx.from) throw new HttpError(400, "No passing it straight back!");
    if (!nearP(mine, t, PASS_M, now)) throw new HttpError(400, "Too far. Get closer!");
    if (!(await setFx(h, Object.assign({}, fx, { holder: t.pid, from: mine.pid })))) throw new HttpError(409, "Too slow! Try again");
    await notify([t.pid], { title: "🥔 " + mine.name + " passed you the potato!", body: "Pass it on before it blows!", url: "/?hunt=" + code, tag: "pt-" + code });
    return true;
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
