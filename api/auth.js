// Each phone gets its own key on first visit, automatically. There are no passwords:
// players tick their name on the welcome screen, exactly like before.
import { q } from "../lib/db.js";
import { route, HttpError, body, caller, newId, newSession } from "../lib/http.js";

export default route(["POST"], async (req) => {
  const action = body(req).action;
  if (action === "device") {
    const id = newId(12);
    await q("INSERT INTO devices (id) VALUES ($1)", [id]);
    return { token: await newSession(id), uid: id };
  }
  if (action === "me") {
    const me = await caller(req, true);
    return { uid: me.id };
  }
  throw new HttpError(400, "Unknown action");
});
