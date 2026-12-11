// AI helper (new puzzle packs, Antakshari song check). Your Claude API key stays on the server.
// Set ANTHROPIC_API_KEY in Vercel > Settings > Environment Variables.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller } from "../lib/http.js";

const MODELS = {
  quick: process.env.AI_MODEL_QUICK || "claude-haiku-5-5",
  default: process.env.AI_MODEL_DEFAULT || "claude-sonnet-5-5",
};
const DAILY = parseInt(process.env.AI_DAILY_LIMIT || "60", 10); // per phone, per day

export default route(["POST"], async (req) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, "AI is off: no API key set");
  const me = await caller(req);
  const b = body(req);
  const prompt = String(b.prompt || "").slice(0, 60000);
  if (!prompt) throw new HttpError(400, "Empty prompt");

  const used = await q(
    `INSERT INTO ai_usage (device_id, day, n) VALUES ($1, current_date, 1)
     ON CONFLICT (device_id, day) DO UPDATE SET n = ai_usage.n + 1 RETURNING n`,
    [me.id]
  );
  if (used[0].n > DAILY) throw new HttpError(429, "Daily AI limit reached. Try again tomorrow.");

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: b.tier === "quick" ? MODELS.quick : MODELS.default,
      max_tokens: b.tier === "quick" ? 400 : 4000,
      system: b.json ? "Reply with valid JSON only. No prose, no code fences." : undefined,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Anthropic error", r.status, out && out.error);
    throw new HttpError(502, r.status === 401 ? "AI key is wrong" : "AI is busy, try again");
  }
  const text = (out.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  return { text };
});
