// Profiles: create, unlock with a PIN on a new phone, forgot PIN by email, groups, friends, delete.
import { randomBytes, randomInt } from "node:crypto";
import { q } from "../lib/db.js";
import { route, HttpError, body, caller, sha } from "../lib/http.js";
import {
  cleanName, cleanPin, hashPin, pinMatches, cleanAv, cleanPhoto, cleanEmail, maskEmail, pidOk,
  normCode, newGroup, holds, mustHold, circleIds, canSee, migrate,
} from "../lib/profiles.js";
import { sendMail, mailReady, codeEmail } from "../lib/mail.js";

const LOCK_TRIES = 5, LOCK_MIN = 15, GLOBAL_TRIES = 20;

async function getP(id) {
  if (!pidOk(id)) return null;
  return (await q("SELECT * FROM profiles WHERE id = $1", [id]))[0] || null;
}
const pub = (p) => ({ id: p.id, name: p.name, av: p.av || {}, photo: p.photo || null });
const own = (p) => Object.assign(pub(p), { email: maskEmail(p.email), claimed: !!p.pin_hash });
const link = (dev, pid) => q("INSERT INTO device_profiles (device_id, profile_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [dev, pid]);

async function nameFree(name, except) {
  const r = await q("SELECT id FROM profiles WHERE name_l = $1", [name.toLowerCase()]);
  return !r[0] || r[0].id === except;
}
async function checkPin(dev, p, pin) {
  const now = Date.now();
  const f = (await q("SELECT n, until FROM pin_fails WHERE device_id = $1 AND profile_id = $2", [dev, p.id]))[0];
  const wait = (t) => Math.max(1, Math.ceil((new Date(t).getTime() - now) / 60000));
  if (f && f.until && new Date(f.until).getTime() > now) throw new HttpError(429, `Too many wrong PINs. Try again in ${wait(f.until)} min, or use "Forgot PIN"`);
  if (p.lock_until && new Date(p.lock_until).getTime() > now) throw new HttpError(429, `This profile is locked for ${wait(p.lock_until)} min after too many wrong PINs. Use "Forgot PIN" to get in now`);
  if (pinMatches(pin, p.pin_salt, p.pin_hash)) {
    await q("DELETE FROM pin_fails WHERE device_id = $1 AND profile_id = $2", [dev, p.id]);
    if (p.fails) await q("UPDATE profiles SET fails = 0 WHERE id = $1", [p.id]);
    return;
  }
  const n = ((f && f.n) || 0) + 1;
  await q(`INSERT INTO pin_fails (device_id, profile_id, n, until, at) VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (device_id, profile_id) DO UPDATE SET n = EXCLUDED.n, until = EXCLUDED.until, at = now()`,
    [dev, p.id, n >= LOCK_TRIES ? 0 : n, n >= LOCK_TRIES ? new Date(now + LOCK_MIN * 60000) : null]);
  const g = (p.fails || 0) + 1;
  await q("UPDATE profiles SET fails = $2, lock_until = $3 WHERE id = $1",
    [p.id, g >= GLOBAL_TRIES ? 0 : g, g >= GLOBAL_TRIES ? new Date(now + 60 * 60000) : p.lock_until]);
  if (n >= LOCK_TRIES) throw new HttpError(429, `Too many wrong PINs. Try again in ${LOCK_MIN} min, or use "Forgot PIN"`);
  throw new HttpError(403, `Wrong PIN. ${LOCK_TRIES - n} ${LOCK_TRIES - n === 1 ? "try" : "tries"} left`);
}

async function circle(pid) {
  const groups = await q(
    `SELECT g.id, g.code, g.name, g.owner, array_agg(m2.profile_id) AS members
       FROM group_members m JOIN groups g ON g.id = m.group_id JOIN group_members m2 ON m2.group_id = g.id
      WHERE m.profile_id = $1 GROUP BY g.id ORDER BY min(m.joined)`, [pid]);
  const fr = await q("SELECT a, b, status, by FROM friends WHERE a = $1 OR b = $1", [pid]);
  const friendIds = fr.filter((f) => f.status === "ok").map((f) => (f.a === pid ? f.b : f.a));
  const reqIn = fr.filter((f) => f.status === "pending" && f.by !== pid).map((f) => (f.a === pid ? f.b : f.a));
  const reqOut = fr.filter((f) => f.status === "pending" && f.by === pid).map((f) => (f.a === pid ? f.b : f.a));
  const ids = new Set(friendIds);
  groups.forEach((g) => g.members.forEach((m) => ids.add(m)));
  reqIn.concat(reqOut).forEach((id) => ids.add(id));
  ids.delete(pid);
  const rows = ids.size ? await q("SELECT id, name, av, photo FROM profiles WHERE id = ANY($1::text[])", [[...ids]]) : [];
  const seeAll = new Set(await circleIds(pid));
  const people = rows.map((p) => {
    const o = seeAll.has(p.id) ? pub(p) : { id: p.id, name: p.name, av: {}, photo: null }; // pending requests: name only
    o.friend = friendIds.includes(p.id) ? "ok" : reqIn.includes(p.id) ? "in" : reqOut.includes(p.id) ? "out" : null;
    o.visible = seeAll.has(p.id);
    return o;
  });
  return { groups: groups.map((g) => ({ id: g.id, code: g.code, name: g.name, owner: g.owner, members: g.members })), people };
}

function summary(data) {
  let kv = {};
  try { kv = typeof data.kv === "string" ? JSON.parse(data.kv) : data.kv || {}; } catch {}
  const st = kv.stats || {}, int = (v) => (Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : 0);
  return {
    score: int(st.score), played: int(st.played), wins: int(st.wins), best: int(st.best),
    streak: int((kv.dstreak || {}).n), dbest: int(kv.dbest),
    badges: Array.isArray(kv.badges) ? kv.badges.filter((b) => typeof b === "string").slice(0, 200) : [],
  };
}

export default route(["POST"], async (req) => {
  const me = await caller(req);
  const dev = me.id;
  const b = body(req);
  await migrate();
  const a = b.action;

  if (a === "mine") {
    const rows = await q("SELECT p.* FROM profiles p JOIN device_profiles d ON d.profile_id = p.id WHERE d.device_id = $1 ORDER BY d.added", [dev]);
    return { profiles: rows.map(own), mail: mailReady() };
  }

  if (a === "search") {
    if (b.id && pidOk(b.id)) {
      const r = await getP(b.id);
      return { results: r ? [{ id: r.id, name: r.name, claimed: !!r.pin_hash }] : [] };
    }
    const s = String(b.q || "").toLowerCase().replace(/[^a-z0-9 _.-]/g, "").trim().slice(0, 16);
    if (s.length < 2) return { results: [] };
    const like = s.replace(/[\\%_]/g, (c) => "\\" + c);
    const rows = await q(
      `SELECT id, name, pin_hash IS NOT NULL AS claimed FROM profiles
        WHERE name_l LIKE $1 OR name_l LIKE $2 ORDER BY (name_l = $3) DESC, length(name), name LIMIT 6`,
      [like + "%", "% " + like + "%", s]);
    return { results: rows.map((r) => ({ id: r.id, name: r.name, claimed: r.claimed })) };
  }

  if (a === "create") {
    const name = cleanName(b.name);
    if (name.length < 2) throw new HttpError(400, "Name needs at least 2 letters");
    const pin = cleanPin(b.pin);
    const email = b.email ? cleanEmail(b.email) : null;
    if (!(await nameFree(name))) throw new HttpError(409, `"${name}" is taken. Try adding a number or your surname`);
    const id = (name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) || "p") + randomBytes(3).toString("hex");
    const h = hashPin(pin);
    try {
      await q(`INSERT INTO profiles (id, name, name_l, pin_hash, pin_salt, email, av, photo) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
        [id, name, name.toLowerCase(), h.hash, h.salt, email, JSON.stringify(cleanAv(b.av)), b.photo ? cleanPhoto(b.photo) : null]);
    } catch (e) { if (e && e.code === "23505") throw new HttpError(409, `"${name}" is taken. Try another name`); throw e; }
    await link(dev, id);
    return { profile: own(await getP(id)) };
  }

  if (a === "unlock") {
    const p = await getP(b.id);
    if (!p) throw new HttpError(404, "Couldn't find that profile");
    if (!p.pin_hash) return { needClaim: true, name: p.name };
    await checkPin(dev, p, cleanPin(b.pin));
    await link(dev, p.id);
    return { profile: own(p) };
  }

  if (a === "claim") {
    const p = await getP(b.id);
    if (!p) throw new HttpError(404, "Couldn't find that profile");
    const pin = cleanPin(b.pin), email = b.email ? cleanEmail(b.email) : null, h = hashPin(pin);
    const r = await q("UPDATE profiles SET pin_hash = $2, pin_salt = $3, email = COALESCE($4, email), updated = now() WHERE id = $1 AND pin_hash IS NULL RETURNING *",
      [p.id, h.hash, h.salt, email]);
    if (!r[0]) throw new HttpError(409, "Someone already set a PIN for this profile. Enter the PIN, or use \"Forgot PIN\"");
    await link(dev, p.id);
    return { profile: own(r[0]) };
  }

  if (a === "recover_send") {
    const p = await getP(b.id);
    if (!p) throw new HttpError(404, "Couldn't find that profile");
    if (!p.email) throw new HttpError(400, "This profile has no recovery email. Ask a friend who has it unlocked to add one, or make a new profile");
    const c = (await q("SELECT * FROM email_codes WHERE profile_id = $1", [p.id]))[0];
    const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    if (c && c.sent_at && Date.now() - new Date(c.sent_at).getTime() < 60000) throw new HttpError(429, "Code already sent. Wait a minute before asking again");
    const dayN = c && c.day && new Date(c.day).toISOString().slice(0, 10) === today ? c.day_n : 0;
    if (dayN >= 5) throw new HttpError(429, "Too many codes today. Try again tomorrow");
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    await q(`INSERT INTO email_codes (profile_id, code_hash, expires, tries, sent_at, day, day_n) VALUES ($1, $2, now() + interval '10 minutes', 0, now(), $3, $4)
             ON CONFLICT (profile_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires = EXCLUDED.expires, tries = 0, sent_at = now(), day = EXCLUDED.day, day_n = EXCLUDED.day_n`,
      [p.id, sha(p.id + ":" + code), today, dayN + 1]);
    const m = codeEmail(p.name, code);
    await sendMail(p.email, m.subject, m.text, m.html);
    return { sentTo: maskEmail(p.email) };
  }

  if (a === "recover_verify") {
    const p = await getP(b.id);
    if (!p) throw new HttpError(404, "Couldn't find that profile");
    const c = (await q("SELECT * FROM email_codes WHERE profile_id = $1", [p.id]))[0];
    if (!c || !c.code_hash || new Date(c.expires).getTime() < Date.now()) throw new HttpError(400, "That code has expired. Ask for a new one");
    if (c.tries >= 5) throw new HttpError(429, "Too many wrong codes. Ask for a new one");
    const code = String(b.code || "").replace(/\D/g, "");
    if (sha(p.id + ":" + code) !== c.code_hash) {
      await q("UPDATE email_codes SET tries = tries + 1 WHERE profile_id = $1", [p.id]);
      throw new HttpError(403, "Wrong code. Check the email again");
    }
    const h = hashPin(cleanPin(b.pin));
    await q("UPDATE profiles SET pin_hash = $2, pin_salt = $3, fails = 0, lock_until = NULL, updated = now() WHERE id = $1", [p.id, h.hash, h.salt]);
    await q("UPDATE email_codes SET code_hash = NULL WHERE profile_id = $1", [p.id]);
    await q("DELETE FROM pin_fails WHERE profile_id = $1", [p.id]);
    await link(dev, p.id);
    return { profile: own(await getP(p.id)) };
  }

  // Everything below acts as one of this phone's profiles.
  const pid = String(b.pid || "");
  await mustHold(dev, pid);
  const p = await getP(pid);
  if (!p) throw new HttpError(404, "That profile was deleted");

  if (a === "forget") {
    await q("DELETE FROM device_profiles WHERE device_id = $1 AND profile_id = $2", [dev, pid]);
    return { ok: true };
  }

  if (a === "update") {
    const sets = [], vals = [pid];
    const put = (col, v, cast = "") => { vals.push(v); sets.push(`${col} = $${vals.length}${cast}`); };
    if (b.name != null) {
      const name = cleanName(b.name);
      if (name.length < 2) throw new HttpError(400, "Name needs at least 2 letters");
      if (!(await nameFree(name, pid))) throw new HttpError(409, `"${name}" is taken. Try another name`);
      put("name", name); put("name_l", name.toLowerCase());
    }
    if (b.av != null) put("av", JSON.stringify(cleanAv(b.av)), "::jsonb");
    if (b.photo !== undefined) put("photo", cleanPhoto(b.photo));
    if (b.email !== undefined || b.newPin != null) {
      if (p.pin_hash) await checkPin(dev, p, cleanPin(b.pin));
      if (b.email !== undefined) put("email", cleanEmail(b.email));
      if (b.newPin != null) { const h = hashPin(cleanPin(b.newPin)); put("pin_hash", h.hash); put("pin_salt", h.salt); }
    }
    if (!sets.length) return { profile: own(p) };
    const r = await q(`UPDATE profiles SET ${sets.join(", ")}, updated = now() WHERE id = $1 RETURNING *`, vals);
    return { profile: own(r[0]) };
  }

  if (a === "delete") {
    if (p.pin_hash) await checkPin(dev, p, cleanPin(b.pin));
    if (cleanName(b.confirm).toLowerCase() !== p.name.toLowerCase()) throw new HttpError(400, "Type your name exactly to confirm");
    await q("DELETE FROM docs WHERE path = $1", ["data/users/group/p_" + pid]);
    await q("DELETE FROM group_members WHERE profile_id = $1", [pid]);
    await q("DELETE FROM groups g WHERE NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id)");
    await q("UPDATE groups SET owner = NULL WHERE owner = $1", [pid]);
    await q("DELETE FROM friends WHERE a = $1 OR b = $1", [pid]);
    await q("DELETE FROM device_profiles WHERE profile_id = $1", [pid]);
    await q("DELETE FROM pin_fails WHERE profile_id = $1", [pid]);
    await q("DELETE FROM email_codes WHERE profile_id = $1", [pid]);
    await q("DELETE FROM profiles WHERE id = $1", [pid]);
    return { ok: true };
  }

  if (a === "circle") return circle(pid);

  if (a === "view") {
    const of = String(b.of || "");
    const t = await getP(of);
    if (!t || !(await canSee(pid, of))) throw new HttpError(403, "This profile is private. Add them as a friend to see it");
    const d = (await q("SELECT data FROM docs WHERE path = $1", ["data/users/group/p_" + of]))[0];
    return Object.assign(pub(t), summary((d && d.data) || {}));
  }

  if (a === "group_create") {
    const name = String(b.name || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
    if (name.length < 2) throw new HttpError(400, "Give the group a name");
    const n = (await q("SELECT count(*)::int AS n FROM group_members WHERE profile_id = $1", [pid]))[0].n;
    if (n >= 20) throw new HttpError(429, "You're in 20 groups already. Leave one first");
    const g = await newGroup(name, pid);
    await q("INSERT INTO group_members (group_id, profile_id) VALUES ($1, $2)", [g.id, pid]);
    return Object.assign(await circle(pid), { made: g });
  }
  if (a === "group_join") {
    const code = normCode(b.code);
    const g = code && (await q("SELECT id, name FROM groups WHERE code = $1", [code]))[0];
    if (!g) throw new HttpError(404, "No group with that code. Check it and try again");
    const n = (await q("SELECT count(*)::int AS n FROM group_members WHERE group_id = $1", [g.id]))[0].n;
    if (n >= 200) throw new HttpError(429, "That group is full");
    await q("INSERT INTO group_members (group_id, profile_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [g.id, pid]);
    return Object.assign(await circle(pid), { joined: g });
  }
  if (a === "group_leave") {
    await q("DELETE FROM group_members WHERE group_id = $1 AND profile_id = $2", [String(b.gid || ""), pid]);
    await q("DELETE FROM groups g WHERE g.id = $1 AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id)", [String(b.gid || "")]);
    return circle(pid);
  }

  if (a === "friend_add" || a === "friend_ok" || a === "friend_no") {
    const other = String(b.other || "");
    if (!pidOk(other) || other === pid || !(await getP(other))) throw new HttpError(404, "Couldn't find that player");
    const [x, y] = pid < other ? [pid, other] : [other, pid];
    const f = (await q("SELECT * FROM friends WHERE a = $1 AND b = $2", [x, y]))[0];
    if (a === "friend_no") await q("DELETE FROM friends WHERE a = $1 AND b = $2", [x, y]);
    else if (a === "friend_ok") {
      if (!f || f.status !== "pending" || f.by === pid) throw new HttpError(400, "No friend request from them");
      await q("UPDATE friends SET status = 'ok' WHERE a = $1 AND b = $2", [x, y]);
    } else if (!f) {
      const n = (await q("SELECT count(*)::int AS n FROM friends WHERE (a = $1 OR b = $1)", [pid]))[0].n;
      if (n >= 300) throw new HttpError(429, "That's a lot of friends! Remove some first");
      await q("INSERT INTO friends (a, b, status, by) VALUES ($1, $2, 'pending', $3)", [x, y, pid]);
    } else if (f.status === "pending" && f.by !== pid) await q("UPDATE friends SET status = 'ok' WHERE a = $1 AND b = $2", [x, y]);
    return circle(pid);
  }

  throw new HttpError(400, "Unknown action");
});
