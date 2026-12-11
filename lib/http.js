// Shared helpers for the API routes: errors, JSON replies, phone tokens.
import { createHash, randomBytes } from "node:crypto";
import { q } from "./db.js";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Wrap a route so every error becomes a clean JSON reply.
export function route(methods, fn) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!methods.includes(req.method)) throw new HttpError(405, "Method not allowed");
      const out = await fn(req, res);
      if (!res.headersSent) res.status(200).json(out ?? { ok: true });
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      if (!res.headersSent) res.status(status).json({ error: status >= 500 && !e.status ? "Server error" : e.message });
    }
  };
}

export const newId = (n = 12) => randomBytes(n).toString("base64url");
export const sha = (s) => createHash("sha256").update(s).digest("hex");

export async function newSession(deviceId) {
  const token = newId(32);
  await q("INSERT INTO sessions (token_hash, device_id) VALUES ($1, $2)", [sha(token), deviceId]);
  return token;
}

// Which phone is calling? Reads "Authorization: Bearer <token>".
export async function caller(req, required = true) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (token) {
    const rows = await q("SELECT device_id AS id FROM sessions WHERE token_hash = $1", [sha(token)]);
    if (rows[0]) return rows[0];
  }
  if (required) throw new HttpError(401, "Session expired");
  return null;
}

export function body(req) {
  const b = req.body;
  if (b && typeof b === "object") return b;
  try { return JSON.parse(b || "{}"); } catch { return {}; }
}
