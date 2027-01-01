// Dares and confessions your friends add in 7 Up 7 Down, shared with every player.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";

const KINDS = ["dare", "conf", "fact"];
const clean = (s, n = 120) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
// A fact is sent as [sentence with ____, answer, who it's about, fake, fake].
function fact(s) {
  let a; try { a = JSON.parse(s); } catch { a = null; }
  if (!Array.isArray(a)) throw new HttpError(400, "That fact didn't save. Try again");
  a = a.slice(0, 5).map((x, i) => clean(x, i ? 40 : 140));
  if (a[0].split("____").length !== 2 || !a[1]) throw new HttpError(400, "Add the fact and its real answer");
  return JSON.stringify(a);
}

export default route(["GET", "POST", "DELETE"], async (req) => {
  const me = await caller(req);

  if (req.method === "GET") {
    const rows = await q("SELECT kind, text, owner_name, owner FROM shared WHERE kind <> 'fact' ORDER BY created DESC LIMIT 2000", []);
    // Facts are about real people, so only the writer's friends and group members get them.
    const facts = await q(
      `WITH mine AS (SELECT profile_id AS id FROM device_profiles WHERE device_id = $1),
       circ AS (SELECT id FROM mine
         UNION SELECT b FROM friends WHERE status = 'ok' AND a IN (SELECT id FROM mine)
         UNION SELECT a FROM friends WHERE status = 'ok' AND b IN (SELECT id FROM mine)
         UNION SELECT profile_id FROM group_members WHERE group_id IN (SELECT group_id FROM group_members WHERE profile_id IN (SELECT id FROM mine)))
       SELECT kind, text, owner_name, owner FROM shared WHERE kind = 'fact'
         AND (owner = $1 OR owner IN (SELECT device_id FROM device_profiles WHERE profile_id IN (SELECT id FROM circ)))
       ORDER BY created DESC LIMIT 300`, [me.id]);
    rows.push(...facts);
    const out = { dare: [], conf: [], fact: [] };
    rows.forEach((r) => out[r.kind] && out[r.kind].push({ t: r.text, by: r.owner_name || "a friend", mine: r.owner === me.id }));
    return out;
  }

  const b = body(req);
  if (!KINDS.includes(b.kind)) throw new HttpError(400, "Unknown kind");
  const text = b.kind === "fact" ? fact(b.text) : clean(b.text);
  if (text.length < 4) throw new HttpError(400, "Too short");

  if (req.method === "POST") {
    const n = (await q("SELECT count(*)::int AS n FROM shared WHERE owner = $1", [me.id]))[0].n;
    if (n >= 200) throw new HttpError(429, "You've shared 200 already");
    await q(
      "INSERT INTO shared (kind, text, owner, owner_name) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      [b.kind, text, me.id, b.by ? clean(b.by).slice(0, 24) : null]
    );
    return { ok: true };
  }

  await q("DELETE FROM shared WHERE kind = $1 AND lower(text) = lower($2) AND owner = $3", [b.kind, text, me.id]);
  return { ok: true };
});
