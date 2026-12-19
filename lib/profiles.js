// Player profiles: PINs, which phones unlocked which profile, groups and friends.
// A PIN is 1 to 4 of anything (numbers, letters, emoji). It is stored scrambled (scrypt), never as typed.
import { scryptSync, randomBytes, timingSafeEqual, randomInt } from "node:crypto";
import { q } from "./db.js";
import { HttpError } from "./http.js";

// The original six friends, so their old progress carries over.
const OG = [["suku", "Suku"], ["tiger", "Tiger"], ["sector5", "Sector 5"], ["simp", "Simp"], ["2min", "2 Min"], ["dahisar", "Dahisar ki D"]];

export const cleanName = (s) => String(s || "").replace(/[^A-Za-z0-9 _.-]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
export const pidOk = (s) => typeof s === "string" && /^[a-z0-9]{1,40}$/.test(s);

const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
export function cleanPin(raw) {
  const p = String(raw == null ? "" : raw).normalize("NFC").replace(/\s+/g, "");
  const n = seg ? [...seg.segment(p)].length : [...p].length;
  if (!p || n < 1 || n > 4 || p.length > 40) throw new HttpError(400, "Your PIN is 1 to 4 characters: numbers, letters or emoji");
  return p;
}
export function hashPin(pin) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(pin, salt, 32).toString("hex") };
}
export function pinMatches(pin, salt, hash) {
  if (!salt || !hash) return false;
  const a = scryptSync(pin, salt, 32), b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function cleanAv(av) {
  const o = {};
  if (!av || typeof av !== "object") return o;
  if (typeof av.f === "string" && /^[0-9a-z]{9}$/.test(av.f)) o.f = av.f;
  if (typeof av.e === "string" && av.e.length <= 16 && !/[<>"'&]/.test(av.e)) o.e = av.e;
  if (typeof av.c === "string" && /^#[0-9a-f]{6}$/i.test(av.c)) o.c = av.c;
  else if (Number.isInteger(av.c) && av.c >= 0 && av.c < 20) o.c = av.c;
  return o;
}
export function cleanPhoto(p) {
  if (p === null || p === "") return null;
  if (typeof p !== "string" || !/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(p)) throw new HttpError(400, "That photo didn't work. Try another one");
  if (p.length > 60000) throw new HttpError(413, "That photo is too big");
  return p;
}
export function cleanEmail(e) {
  if (e === null || e === "") return null;
  const s = String(e).trim().toLowerCase();
  if (s.length > 120 || !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(s)) throw new HttpError(400, "That email doesn't look right");
  return s;
}
export const maskEmail = (e) => {
  if (!e) return null;
  const [u, d] = e.split("@");
  return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "*".repeat(Math.min(6, u.length - 2))) + "@" + d;
};

const CODE_L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export function groupCode() {
  let s = "";
  for (let i = 0; i < 4; i++) s += CODE_L[randomInt(CODE_L.length)];
  return s + "-" + String(randomInt(10, 100));
}
export const normCode = (c) => {
  const s = String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 6 ? s.slice(0, 4) + "-" + s.slice(4) : null;
};

export async function newGroup(name, owner) {
  for (let i = 0; i < 8; i++) {
    const id = "g" + randomBytes(6).toString("hex"), code = groupCode();
    const r = await q("INSERT INTO groups (id, code, name, owner) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id, code, name", [id, code, name, owner]);
    if (r[0]) return r[0];
  }
  throw new HttpError(500, "Couldn't make a group code. Try again");
}

// Does this phone hold this profile?
export async function holds(deviceId, pid) {
  if (!pidOk(pid)) return false;
  return (await q("SELECT 1 FROM device_profiles WHERE device_id = $1 AND profile_id = $2", [deviceId, pid])).length > 0;
}
export async function mustHold(deviceId, pid) {
  if (!(await holds(deviceId, pid))) throw new HttpError(403, "Unlock this profile on this phone first");
}

// Everyone this player may see: friends plus people in their groups.
export async function circleIds(pid) {
  const rows = await q(
    `SELECT b AS id FROM friends WHERE a = $1 AND status = 'ok'
     UNION SELECT a FROM friends WHERE b = $1 AND status = 'ok'
     UNION SELECT m2.profile_id FROM group_members m1 JOIN group_members m2 ON m1.group_id = m2.group_id WHERE m1.profile_id = $1`,
    [pid]
  );
  return rows.map((r) => r.id).filter((id) => id !== pid);
}
export async function canSee(viewer, target) {
  if (viewer === target) return true;
  const r = await q(
    `SELECT 1 FROM friends WHERE status = 'ok' AND ((a = $1 AND b = $2) OR (a = $2 AND b = $1))
     UNION SELECT 1 FROM group_members m1 JOIN group_members m2 ON m1.group_id = m2.group_id WHERE m1.profile_id = $1 AND m2.profile_id = $2
     LIMIT 1`,
    [viewer, target]
  );
  return r.length > 0;
}

// One-time move from the old shared player list: every old player becomes an unclaimed profile
// (no PIN yet) in a starter group, so the friends leaderboard and progress carry over.
let migrated = null;
export function migrate() {
  if (migrated) return migrated;
  migrated = (async () => {
    const done = await q("SELECT v FROM meta WHERE k = 'migrated_v97'");
    if (done[0]) return;
    const roster = (await q("SELECT data FROM docs WHERE path = 'data/users/group/roster'"))[0];
    const rd = (roster && roster.data) || {}, pc = rd.pcustom || {}, removed = new Set(rd.removed || []);
    const docs = await q("SELECT path, nick FROM docs WHERE coll = 'users' AND path LIKE 'data/users/group/p\\_%'");
    const people = new Map();
    const add = (rawId, name) => {
      const id = String(rawId || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!id || removed.has(rawId) || people.has(id)) return;
      const c = pc[rawId] || {};
      people.set(id, { id, name: cleanName(c.n || name) || "Player", av: cleanAv(c) });
    };
    OG.forEach(([id, n]) => add(id, n));
    (rd.players || []).forEach((p) => p && add(p.id, p.name));
    docs.forEach((d) => add(d.path.slice("data/users/group/p_".length), d.nick));
    if (people.size) {
      const g = await newGroup("Clueless OG", null);
      for (const p of people.values()) {
        let name = p.name, n = 2;
        while ((await q("SELECT 1 FROM profiles WHERE name_l = $1", [name.toLowerCase()])).length) name = (p.name.slice(0, 13) + " " + n++).trim();
        const r = await q("INSERT INTO profiles (id, name, name_l, av) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING RETURNING id",
          [p.id, name, name.toLowerCase(), JSON.stringify(p.av)]);
        if (r[0]) await q("INSERT INTO group_members (group_id, profile_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [g.id, p.id]);
      }
    }
    await q("INSERT INTO meta (k, v) VALUES ('migrated_v97', $1) ON CONFLICT DO NOTHING", [String(Date.now())]);
  })();
  migrated.catch(() => { migrated = null; });
  return migrated;
}
