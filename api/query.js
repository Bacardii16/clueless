// Deep Cut: everyone's saved answers for one puzzle, used to work out how rare an answer is.
import { q } from "../lib/db.js";
import { route, HttpError, caller } from "../lib/http.js";

export default route(["GET"], async (req) => {
  await caller(req);
  const coll = String(req.query.coll || "");
  const contains = String(req.query.contains || "").slice(0, 200);
  const limit = Math.max(1, Math.min(500, parseInt(req.query.limit, 10) || 500));
  if (coll !== "deepcut" || !contains) throw new HttpError(400, "Only Deep Cut lookups are allowed");
  const rows = await q(
    "SELECT path, data FROM docs WHERE coll = 'deepcut' AND ids @> ARRAY[$1]::text[] ORDER BY updated DESC LIMIT $2",
    [contains, limit]
  );
  return { docs: rows.map((r) => ({ id: r.path.slice("deepcut/".length), data: r.data })) };
});
