// Dares and confessions your friends add in 7 Up 7 Down, shared with every player.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";

const KINDS = ["dare", "conf"];
const clean = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

export default route(["GET", "POST", "DELETE"], async (req) => {
  const me = await caller(req);

  if (req.method === "GET") {
    const rows = await q("SELECT kind, text, owner_name, owner FROM shared ORDER BY created DESC LIMIT 2000", []);
    const out = { dare: [], conf: [] };
    rows.forEach((r) => out[r.kind] && out[r.kind].push({ t: r.text, by: r.owner_name || "a friend", mine: r.owner === me.id }));
    return out;
  }

  const b = body(req);
  if (!KINDS.includes(b.kind)) throw new HttpError(400, "Unknown kind");
  const text = clean(b.text);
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
