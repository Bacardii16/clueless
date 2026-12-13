// Turn game alerts on/off for this phone.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";
import { pushKey, notify } from "../lib/push.js";

export default route(["GET", "POST"], async (req) => {
  const me = await caller(req);
  if (req.method === "GET") {
    const n = (await q("SELECT COUNT(*)::int AS n FROM push_subs WHERE owner = $1", [me.id]))[0].n;
    return { key: pushKey(), on: n > 0 };
  }
  const b = body(req);
  if (b.action === "sub") {
    const s = b.sub || {};
    if (typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000 || !s.keys || !s.keys.p256dh || !s.keys.auth)
      throw new HttpError(400, "That alert setup didn't work");
    const sub = { endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh).slice(0, 200), auth: String(s.keys.auth).slice(0, 100) } };
    await q(`INSERT INTO push_subs (owner, endpoint, sub) VALUES ($1, $2, $3::jsonb)
      ON CONFLICT (endpoint) DO UPDATE SET owner = EXCLUDED.owner, sub = EXCLUDED.sub, created = now()`, [me.id, sub.endpoint, JSON.stringify(sub)]);
    if (b.test) await notify([me.id], { title: "🔔 Alerts are on", body: "You'll hear from Clueless when a game needs you.", tag: "test" });
    return { on: true };
  }
  if (b.action === "unsub") {
    await q("DELETE FROM push_subs WHERE owner = $1" + (b.endpoint ? " AND endpoint = $2" : ""), b.endpoint ? [me.id, String(b.endpoint)] : [me.id]);
    return { on: false };
  }
  throw new HttpError(400, "Unknown action");
});
