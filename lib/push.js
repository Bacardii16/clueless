// Web push: phones that turned on alerts get a notification even with Clueless closed.
// Needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Vercel's environment variables
// (make them once with: npx web-push generate-vapid-keys). Without them, pushes are skipped.
import webpush from "web-push";
import { q } from "./db.js";

let ready = null;
function setup() {
  if (ready !== null) return ready;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (ready = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:clueless@example.com", pub, priv);
  return (ready = true);
}
export const pushKey = () => process.env.VAPID_PUBLIC_KEY || null;

// Send to every phone owned by these device ids. Never throws: a failed alert must not break a game.
export async function notify(ids, msg) {
  try {
    ids = [...new Set((ids || []).filter(Boolean))];
    if (!ids.length || !setup()) return;
    const subs = await q("SELECT id, endpoint, sub FROM push_subs WHERE owner = ANY($1::text[])", [ids]);
    const body = JSON.stringify({ title: msg.title, body: msg.body || "", url: msg.url || "/", tag: msg.tag || null });
    await Promise.all(subs.map(async (r) => {
      try { await webpush.sendNotification(r.sub, body, { TTL: 600, urgency: "high" }); }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await q("DELETE FROM push_subs WHERE id = $1", [r.id]); }
    }));
  } catch (e) { /* ignore */ }
}
