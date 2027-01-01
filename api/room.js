// Rooms for the games played with a code on separate phones: Sea Battle, Carrom, Fake Facts, Colour Cards, Swing Bowling and Gully Cricket.
// One row per room. Every change checks the version number, so two phones can't overwrite each other.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";
import { cmNew, cmOkShot, cmShoot } from "../lib/carrom.js";
import { FF_Q } from "../lib/facts.js";
import { kcNew, kcPlay, kcDraw, kcPass, kcSay, kcCatch, kcLeave, kcPts } from "../lib/cards.js";
import { bwSheet, gcSheet } from "../lib/scores.js";

const L = "ABCDEFGHJKMNPQRSTUVWXYZ", NAMES = { sea: "Sea Battle", carrom: "Carrom", facts: "Fake Facts", cards: "Colour Cards", bowl: "Swing Bowling", gully: "Gully Cricket" }, MAX = { sea: 2, carrom: 2, facts: 10, cards: 8, bowl: 8, gully: 8 };
const DUO = (g) => MAX[g] === 2;
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>"`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const bad = (m, s = 400) => { throw new HttpError(s, m); };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const nameFor = (st, s) => { const n = clean(s, 20) || "Player"; let k = n, i = 2; while (st.ps.some((p) => p.name.toLowerCase() === k.toLowerCase())) k = n.slice(0, 17) + " " + i++; return k; };

/* ---------- Sea Battle: 8 x 8, ships of 4, 3, 3, 2 and 2 ---------- */
const SHIPS = [4, 3, 3, 2, 2];
const cells = ([x, y, n, d]) => Array.from({ length: n }, (_, i) => (d ? (y + i) * 8 + x : y * 8 + x + i));
function fleet(f) {
  if (!Array.isArray(f) || f.length !== SHIPS.length) bad("Place all your ships first");
  const used = new Set();
  return f.map((s, i) => {
    const [x, y, , d] = (Array.isArray(s) ? s : []).map(Number), n = SHIPS[i], v = d ? 1 : 0;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + (v ? 1 : n) > 8 || y + (v ? n : 1) > 8) bad("A ship is off the map");
    cells([x, y, n, v]).forEach((c) => { if (used.has(c)) bad("Two ships overlap"); used.add(c); });
    return [x, y, n, v, i];
  });
}
const sunk = (f, shots) => f.filter((s) => cells(s).every((c) => shots.includes(c)));
const sea = {
  start(st) { st.phase = "place"; st.fleet = [null, null]; st.shots = [[], []]; st.turn = st.first || 0; st.win = -1; st.again = [false, false]; },
  move(st, i, b) {
    if (b.t === "place" && st.phase === "place") { st.fleet[i] = fleet(b.fleet); if (st.fleet[0] && st.fleet[1]) st.phase = "play"; return; }
    if (b.t === "shot" && st.phase === "play") {
      if (st.turn !== i) bad("It's not your turn", 409);
      const c = Number(b.c), f = st.fleet[1 - i], S = st.shots[i];
      if (!Number.isInteger(c) || c < 0 || c > 63) bad("That's off the map");
      if (S.includes(c)) bad("You already fired there", 409);
      S.push(c);
      if (!f.some((s) => cells(s).includes(c))) st.turn = 1 - i;
      else if (sunk(f, S).length === f.length) { st.phase = "over"; st.win = i; st.first = 1 - i; }
      return;
    }
    return false;
  },
  view(st, i) {
    if (!st.fleet) return {};
    const mine = st.shots[i], f = st.fleet[1 - i], all = f ? f.flatMap(cells) : [];
    return { turn: st.turn === i, mine: st.fleet[i], placed: !!st.fleet[i], theyPlaced: !!f, shots: mine.map((c) => [c, all.includes(c) ? 1 : 0]), sunk: f ? sunk(f, mine) : [], inc: st.shots[1 - i], theirs: st.phase === "over" ? f : null };
  },
};

/* ---------- Carrom: the server plays out every shot itself ---------- */
const carrom = {
  start(st) { st.phase = "play"; st.g = cmNew(st.o.each, st.first || 0); st.last = null; st.win = -1; st.again = [false, false]; },
  move(st, i, b) {
    if (b.t !== "shot" || st.phase !== "play") return false;
    if (st.g.turn !== i || Number(b.n) !== st.g.n) bad("It's not your turn", 409);
    const s = [Number(b.x), Number(b.vx), Number(b.vy)];
    if (!cmOkShot(st.g, ...s)) bad("That shot isn't allowed");
    const from = st.g, r = cmShoot(from, ...s);
    st.last = { from, s }; st.g = r.S;
    if (r.S.win >= 0) { st.phase = "over"; st.win = r.S.win; st.first = 1 - (st.first || 0); }
  },
  view(st) { return { g: st.g, last: st.last }; },
};

/* ---------- Fake Facts: write a fake, spot the truth, score ---------- */
const WRITE = 75000, PICK = 45000, SHOW = 40000;
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/^(a|an|the|your|its|their)\s+/, "").replace(/\s+/g, "");
const close = (a, b) => { a = norm(a); b = norm(b); return a === b || (Math.min(a.length, b.length) > 3 && (a.includes(b) || b.includes(a))); };
// Each round keeps its own copy of the question: [sentence, answer, [house fakes], who wrote it, who it's about].
const Q = (st) => st.qq[st.r], same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
// People who already know the answer (the writer and the person it's about) write a fake but don't get to guess.
const knows = (st, i) => { const [, , , by, about] = Q(st), n = st.ps[i].name; return same(by, n) || same(about, n); };
const guessers = (st) => { const on = inGame(st), g = on.filter((i) => !knows(st, i)); return g.length ? g : on; };
const inGame = (st) => st.ps.map((p, i) => i).filter((i) => !st.ps[i].left);
const facts = {
  start(st) {
    const ex = new Set(st.o.seen || []); let pool = FF_Q.map((_, i) => i).filter((i) => !ex.has(i) && !(st.used || []).includes(i));
    if (pool.length < st.o.rounds) pool = FF_Q.map((_, i) => i).filter((i) => !(st.used || []).includes(i));
    if (pool.length < st.o.rounds) { pool = FF_Q.map((_, i) => i); st.used = []; }
    let own = (st.o.own || []).filter((x) => !(st.usedOwn || []).includes(x[0])); if (!own.length && st.o.mix === "only") { own = st.o.own || []; st.usedOwn = []; }
    const n = st.o.rounds, k = st.o.mix === "only" && own.length ? Math.min(n, own.length) : Math.min(own.length, Math.ceil(n / 2)), pick = shuffle(own.slice()).slice(0, k);
    const ids = shuffle(pool).slice(0, st.o.mix === "only" && own.length ? 0 : n - k), all = shuffle(ids.map((i) => [i, FF_Q[i]]).concat(pick.map((x) => [-1, x])));
    st.qs = all.map((x) => x[0]); st.qq = all.map((x) => x[1]); st.usedOwn = (st.usedOwn || []).concat(pick.map((x) => x[0])); st.used = (st.used || []).concat(ids); st.sc = st.ps.map(() => 0); st.r = -1; st.win = -1; st.again = st.ps.map(() => false); facts.next(st);
  },
  next(st) { st.r++; if (st.r >= st.qs.length) { st.phase = "over"; st.until = 0; return; } st.phase = "write"; st.w = {}; st.p = {}; st.opts = null; st.until = Date.now() + WRITE; },
  toPick(st) {
    const [, truth, house] = Q(st), O = [{ t: truth, k: 1, by: [] }];
    Object.entries(st.w).forEach(([i, t]) => { const o = O.find((z) => !z.k && norm(z.t) === norm(t)); if (o) o.by.push(+i); else O.push({ t, by: [+i] }); });
    for (const h of shuffle(house.slice())) { if (O.length >= 4 && O.length > inGame(st).length) break; if (O.length >= 11) break; if (!O.some((o) => close(o.t, h))) O.push({ t: h, by: [], h: 1 }); }
    st.opts = shuffle(O); st.phase = "pick"; st.until = Date.now() + PICK;
  },
  toShow(st) {
    st.add = st.ps.map(() => 0);
    Object.entries(st.p).forEach(([i, k]) => { const o = st.opts[k]; if (o.k) st.add[i] += 2; else o.by.forEach((a) => { st.add[a] += 1; }); });
    st.add.forEach((n, i) => { st.sc[i] = (st.sc[i] || 0) + n; }); st.phase = "show"; st.until = Date.now() + SHOW;
  },
  // Moves on when everyone is done or the time is up. Returns true if something changed.
  tick(st) {
    const on = inGame(st); if (!on.length) return false;
    if (st.phase === "write" && (Date.now() > st.until || on.every((i) => st.w[i] != null))) { facts.toPick(st); return true; }
    if (st.phase === "pick" && (Date.now() > st.until || guessers(st).every((i) => st.p[i] != null))) { facts.toShow(st); return true; }
    if (st.phase === "show" && Date.now() > st.until) { facts.next(st); return true; }
    return false;
  },
  move(st, i, b) {
    if (b.r !== undefined && Number(b.r) !== st.r) return false;
    if (b.t === "write" && st.phase === "write") {
      const t = clean(b.text, 40).replace(/[.!\s]+$/, ""); if (!norm(t)) bad("Type a fake answer");
      if (close(t, Q(st)[1])) bad("Whoa, that's too close to the real answer! Write a fake one", 409);
      st.w[i] = t; facts.tick(st); return;
    }
    if (b.t === "pick" && st.phase === "pick") {
      if (!guessers(st).includes(i)) bad("You already know this one!", 409);
      const k = Number(b.k); if (!st.opts[k]) bad("Pick an answer"); if (st.opts[k].by.includes(i)) bad("That one's yours!", 409);
      if (st.p[i] != null) return false; st.p[i] = k; facts.tick(st); return;
    }
    if (b.t === "next" && st.phase === "show") { facts.next(st); return; }
    return false;
  },
  view(st, i) {
    if (!st.qs) return { rounds: st.o.rounds, own: (st.o.own || []).length };
    const sh = st.phase === "show", v = { r: st.r, rounds: st.qs.length, sc: st.sc.map((n) => n || 0), left: Math.max(0, st.until - Date.now()), done: st.ps.map((_, k) => (st.phase === "write" ? st.w[k] != null : st.phase === "pick" ? st.p[k] != null || !guessers(st).includes(k) : false)) };
    if (st.phase === "over") return v;
    v.qi = st.qs[st.r]; v.q = Q(st)[0]; if (Q(st)[3]) v.from = Q(st)[3]; v.know = guessers(st).includes(i) ? 0 : 1; v.wrote = st.w[i] ?? null; v.pick = st.p[i] ?? null;
    if (st.opts) v.opts = st.opts.map((o, k) => (sh ? { t: o.t, k: o.k ? 1 : 0, h: o.h ? 1 : 0, by: o.by, got: Object.keys(st.p).filter((z) => st.p[z] === k).map(Number) } : { t: o.t, mine: o.by.includes(i) ? 1 : 0 }));
    if (sh) v.add = st.add; return v;
  },
};
/* ---------- Colour Cards: the server deals, so nobody's phone knows anyone else's cards ---------- */
const TURN = 35000;
const cards = {
  start(st) {
    st.ps = st.ps.filter((p) => !p.left); const n = st.ps.length; st.phase = "play"; st.first = st.first == null ? Math.floor(Math.random() * n) : (st.first + 1) % n;
    st.s = kcNew(n, st.o.stack, st.first); st.win = -1; st.again = []; st.until = Date.now() + TURN + 4000; st.won = st.ps.map((p) => p.won || 0);
  },
  done(st) { st.until = Date.now() + TURN; if (st.s.win >= 0) { st.phase = "over"; st.win = st.s.win; const p = st.ps[st.win]; p.won = (p.won || 0) + 1; } },
  // Out of time: take a card and miss the turn.
  tick(st) { if (st.phase !== "play" || Date.now() < st.until) return false; const t = st.s.t; if (!st.s.drew) kcDraw(st.s, t); if (st.s.t === t && st.s.drew) kcPass(st.s, t); cards.done(st); return true; },
  left(st, i) { if (st.phase === "play") { kcLeave(st.s, i); cards.done(st); } },
  move(st, i, b) {
    if (st.phase !== "play") return false; const S = st.s, k = Number(b.k);
    if (b.t === "play" || b.t === "draw" || b.t === "pass") {
      if (S.t !== i) bad("It's not your turn", 409); if (Number(b.n) !== S.n && S.last && S.last.k !== "say" && S.last.k !== "catch") bad("The table changed. Look again", 409);
      if (b.t === "play" ? !kcPlay(S, i, k, String(b.col || ""), !!b.said) : b.t === "draw" ? !kcDraw(S, i) : !kcPass(S, i)) bad("You can't do that now", 409);
      cards.done(st); return;
    }
    if (b.t === "say") { if (!kcSay(S, i)) return false; return; }
    if (b.t === "catch") { if (!kcCatch(S, i)) bad("Too late!", 409); return; }
    return false;
  },
  view(st, i) {
    if (!st.s) return { stack: st.o.stack }; const S = st.s, over = st.phase === "over";
    return { hand: S.h[i] || [], num: S.h.map((h) => h.length), top: S.p.slice(-4), c: S.c, t: S.t, dir: S.dir, pend: S.pend, pk: S.pk, drew: S.drew, open: S.open, out: S.out, deck: S.d.length, stack: S.stack, n: S.n, last: S.last, left: Math.max(0, st.until - Date.now()),
      won: st.ps.map((p) => p.won || 0), hands: over ? S.h : null, pts: over ? S.h.map(kcPts) : null };
  },
};

/* ---------- Everyone plays the same game at once and the scores race: Swing Bowling and Gully Cricket ---------- */
const race = (ok, sheet, max) => ({
  start(st) { st.ps = st.ps.filter((p) => !p.left); st.phase = "play"; st.seed = Math.floor(Math.random() * 1e9); st.b = st.ps.map(() => []); st.win = -1; st.again = []; },
  end(st, seen) {
    if (st.phase !== "play") return false;
    // Don't wait for ever for a phone that has gone quiet.
    const wait = st.ps.some((p, i) => !p.left && !sheet(st.b[i], st.o).done && !(seen && Date.now() - Number(seen[p.id] || 0) > 90000)); if (wait) return false;
    st.phase = "over"; const T = st.b.map((b, i) => (st.ps[i].left ? -1 : sheet(b, st.o).v)), m = Math.max(...T); st.win = T.filter((x) => x === m).length === 1 ? T.indexOf(m) : -1; return true;
  },
  tick(st, seen) { const on = inGame(st); return on.some((i) => sheet(st.b ? st.b[i] : [], st.o).done) ? this.end(st, seen) : false; },
  left(st) { if (st.phase === "play") this.end(st); },
  move(st, i, b) {
    if (b.t !== "ball" || st.phase !== "play" || Number(b.seed) !== st.seed) return false;
    const L = (Array.isArray(b.list) ? b.list : []).slice(0, max).map(Number), old = st.b[i]; if (!L.every(ok) || L.length <= old.length || !old.every((x, k) => x === L[k])) return false;
    if (!sheet(L, st.o).ok) bad("That score doesn't add up"); st.b[i] = L; this.end(st);
  },
  view(st) { return { seed: st.seed, o: { n: st.o.n, w: st.o.w }, lists: st.b || [], fin: (st.b || []).map((b) => sheet(b, st.o).done) }; },
});
const bowl = race((x) => Number.isInteger(x) && x >= 0 && x <= 10, (b, o) => { const s = bwSheet(b, o.n); return { done: s.done, v: s.total, ok: s.F.every((f, i) => i === o.n - 1 || f.r.reduce((a, x) => a + x, 0) <= 10) }; }, 21);
const gully = race((x) => [-1, 0, 1, 2, 3, 4, 6, 12].includes(x), (b, o) => { const s = gcSheet(b, o.n, o.w); return { done: s.done, v: s.r, ok: b.length <= o.n * 6 && s.w <= o.w }; }, 60);
const G = { sea, carrom, facts, cards, bowl, gully };

function options(game, o) {
  o = o && typeof o === "object" ? o : {};
  if (game === "carrom") return { each: o.each === 5 ? 5 : 9 };
  if (game === "facts") return { rounds: [3, 5, 8, 12].includes(o.rounds) ? o.rounds : 5, seen: (Array.isArray(o.seen) ? o.seen : []).slice(0, 400).filter(Number.isInteger), mix: o.mix === "only" ? "only" : "mix",
    own: (Array.isArray(o.own) ? o.own : []).slice(0, 40).map((x) => Array.isArray(x) ? [clean(x[0], 140), clean(x[1], 40), (Array.isArray(x[2]) ? x[2] : []).slice(0, 2).map((h) => clean(h, 40)).filter(Boolean), clean(x[3], 20), clean(x[4], 20)] : null).filter((x) => x && x[0].split("____").length === 2 && norm(x[1])) };
  if (game === "cards") return { stack: o.stack !== false };
  if (game === "bowl") return { n: o.n === 10 ? 10 : 5 };
  if (game === "gully") return { n: [1, 2, 3, 5].includes(o.n) ? o.n : 2, w: 3 };
  return {};
}
// What one phone is allowed to see.
function view(d, me) {
  const st = d.st, i = st.ps.findIndex((p) => p.id === me), now = Date.now(), h = inGame(st)[0];
  return { code: d.code, game: d.game, ver: d.ver, phase: st.phase, me: i, host: h === i, win: st.win ?? -1, again: st.again || [],
    ps: st.ps.map((p, k) => ({ name: p.name, left: !!p.left, host: k === h, off: now - Number((d.seen || {})[p.id] || 0) > 9000 })), ...G[d.game].view(st, i) };
}
const SEEN = "seen = seen || jsonb_build_object($2::text, $3::bigint)";
async function load(code) { const r = await q("SELECT * FROM rooms WHERE code=$1 AND at > now() - interval '3 hours'", [code]); return r[0]; }
async function change(code, me, fn) {
  for (let k = 0; k < 12; k++) {
    const d = await load(code); if (!d) bad("That game has ended", 404);
    if (fn(d.st, d) === false) return d;
    const r = await q(`UPDATE rooms SET st=$4::jsonb, ver=ver+1, at=now(), ${SEEN} WHERE code=$1 AND ver=$5 RETURNING *`, [code, me, Date.now(), JSON.stringify(d.st), d.ver]);
    if (r[0]) return r[0];
    await new Promise((z) => setTimeout(z, 15 + Math.random() * 40));
  }
  bad("Lots going on! Try that again", 503);
}

export default route(["POST"], async (req) => {
  const me = (await caller(req)).id, b = body(req);
  if (b.action === "create") {
    const game = String(b.game || ""); if (!Object.hasOwn(G, game)) bad("Unknown game");
    const st = { o: options(game, b.o), v: clean(b.v, 20), ps: [], phase: "lobby" }; st.ps.push({ id: me, name: nameFor(st, b.name) });
    await q("DELETE FROM rooms WHERE at < now() - interval '3 hours'");
    for (let i = 0; i < 20; i++) {
      const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
      const r = await q("INSERT INTO rooms (code, game, st, seen) VALUES ($1,$2,$3::jsonb,jsonb_build_object($4::text,$5::bigint)) ON CONFLICT DO NOTHING RETURNING *", [c, game, JSON.stringify(st), me, Date.now()]);
      if (r[0]) return view(r[0], me);
    }
    bad("Couldn't make a game code, try again", 503);
  }
  const code = String(b.code || "").toUpperCase(); if (!/^[A-Z]{4}$/.test(code)) bad("Game codes are 4 letters");
  let d = await load(code);

  if (b.action === "join") {
    const nm = NAMES[b.game] || "game"; if (!d) bad("No " + nm + " game with that code", 404);
    if (d.game !== b.game) bad("That code is for " + NAMES[d.game], 409);
    return view(await change(code, me, (st) => {
      if (st.v !== clean(b.v, 20)) bad("One phone has an older version. Refresh Clueless on both phones", 409);
      const old = st.ps.find((p) => p.id === me);
      if (old) { if (old.left && (DUO(d.game) || (d.st.phase === "play" && d.game !== "facts"))) bad("You left that game. Start a new one", 409); old.left = false; return; }
      if (!inGame(st).length) bad("That game has ended", 404);
      if (!DUO(d.game) && d.game !== "facts" && st.phase === "play") bad("They're in the middle of a game. Join when it ends", 409);
      if (DUO(d.game) ? st.ps.length > 1 : inGame(st).length >= MAX[d.game] || st.ps.length > 30) bad("That game is full", 409);
      if (st.phase === "over" && d.game === "facts") bad("That game just finished. Ask for a new code", 409);
      st.ps.push({ id: me, name: nameFor(st, b.name) }); if (st.sc) st.sc.push(0); if (st.add) st.add.push(0); if (st.again) st.again.push(false);
      if (DUO(d.game)) G[d.game].start(st);
    }), me);
  }
  if (!d) bad("That game has ended", 404);
  const mine = d.st.ps.findIndex((p) => p.id === me); if (mine < 0) bad("You're not in this game", 403);

  if (b.action === "leave") {
    if (d.st.phase === "lobby" && inGame(d.st).every((i) => i === mine)) { await q("DELETE FROM rooms WHERE code=$1", [code]); return { ok: true }; }
    await change(code, me, (st, r) => {
      st.ps[mine].left = true;
      if (DUO(r.game) && st.phase !== "over" && st.phase !== "lobby") { st.phase = "over"; st.win = 1 - mine; st.quit = true; }
      if (r.game === "facts") facts.tick(st); else if (G[r.game].left) G[r.game].left(st, mine);
    });
    return { ok: true };
  }
  if (b.action === "move") {
    d = await change(code, me, (st, r) => {
      if (st.ps[mine].left) bad("You left that game", 409);
      if (b.t === "start" && !DUO(r.game) && st.phase === "lobby") { if (inGame(st)[0] !== mine) bad("Only the host can start", 403); if (inGame(st).length < 2) bad("You need at least 2 players", 409); G[r.game].start(st); return; }
      if (b.t === "again" && st.phase === "over") {
        if (!DUO(r.game)) { if (inGame(st).length < 2) bad("Everyone else has left", 409); G[r.game].start(st); return; }
        if (st.ps.some((p) => p.left)) bad("They left the game", 409);
        st.again[mine] = true; if (st.again.every(Boolean)) G[r.game].start(st); return;
      }
      if ((r.game === "facts" || r.game === "cards") && G[r.game].tick(st)) return; // time ran out first
      return G[r.game].move(st, mine, b);
    });
    return view(d, me);
  }
  // Just checking in. Only send everything when something changed.
  d = (await q(`UPDATE rooms SET ${SEEN} WHERE code=$1 RETURNING *`, [code, me, Date.now()]))[0]; if (!d) bad("That game has ended", 404);
  if (d.game === "facts" && ["write", "pick", "show"].includes(d.st.phase) && Date.now() > d.st.until) d = await change(code, me, (st) => facts.tick(st));
  if (d.game === "cards" && d.st.phase === "play" && Date.now() > d.st.until) d = await change(code, me, (st) => cards.tick(st));
  if ((d.game === "bowl" || d.game === "gully") && d.st.phase === "play") { const s0 = d.seen; if (G[d.game].tick(JSON.parse(JSON.stringify(d.st)), s0)) d = await change(code, me, (st) => G[d.game].tick(st, s0)); }
  const v = view(d, me); return Number(b.ver) === d.ver ? { same: 1, ver: d.ver, ps: v.ps, left: v.left } : v;
});
