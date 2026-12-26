// Air Hockey on two phones. This only introduces the phones to each other (WebRTC offer and answer).
// After that the game runs directly between them, so it stays fast.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";

const L = "ABCDEFGHJKMNPQRSTUVWXYZ";
const name = (s) => String(s || "").replace(/[\u0000-\u001f<>"'`\\]/g, "").trim().slice(0, 20) || "Player";
const sdp = (s) => { s = String(s || ""); if (!s.startsWith("v=0") || s.length > 16000) throw new HttpError(400, "Couldn't set up the connection"); return s; };

export default route(["POST"], async (req) => {
  const me = (await caller(req)).id, b = body(req);
  if (b.action === "create") {
    const offer = sdp(b.offer), target = [5, 7, 10].includes(b.target) ? b.target : 7;
    await q("DELETE FROM duels WHERE host=$1 OR at < now() - interval '15 minutes'", [me]);
    for (let i = 0; i < 20; i++) {
      const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
      const r = await q("INSERT INTO duels (code, host, host_name, offer, target) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING code", [c, me, name(b.name), offer, target]);
      if (r[0]) return { code: c };
    }
    throw new HttpError(503, "Couldn't make a game code, try again");
  }
  const code = String(b.code || "").toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) throw new HttpError(400, "Game codes are 4 letters");
  const d = (await q("SELECT * FROM duels WHERE code=$1 AND at > now() - interval '15 minutes'", [code]))[0];
  if (!d) throw new HttpError(404, "No Air Hockey game with that code");
  if (b.action === "get") {
    if (d.host === me) throw new HttpError(409, "That's your own game. Join from another phone");
    if (d.guest && d.guest !== me) throw new HttpError(409, "Someone already joined that game");
    return { offer: d.offer, name: d.host_name, target: d.target };
  }
  if (b.action === "answer") {
    if (d.host === me) throw new HttpError(409, "That's your own game");
    const r = await q("UPDATE duels SET guest=$2, guest_name=$3, answer=$4 WHERE code=$1 AND (guest IS NULL OR guest=$2) RETURNING code", [code, me, name(b.name), sdp(b.answer)]);
    if (!r[0]) throw new HttpError(409, "Someone already joined that game");
    return { ok: true };
  }
  if (d.host !== me) throw new HttpError(403, "Not your game");
  if (b.action === "poll") return { answer: d.answer, name: d.guest_name };
  if (b.action === "close") { await q("DELETE FROM duels WHERE code=$1", [code]); return { ok: true }; }
  throw new HttpError(400, "Unknown action");
});
