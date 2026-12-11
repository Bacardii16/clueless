/* Clueless hosting layer.
   Gives the game the same "claude.use(...)" helpers it had on Claude, backed by this site's
   own API and database. Loaded before the game.

   How players work (unchanged from the game): tick your name on the welcome screen. No passwords.
   Ticked players' progress is saved online, so ticking your name on any phone carries on where you
   left off. The player list and avatars are shared too. The default "Me" player stays per phone. */
(function () {
  "use strict";
  const TK = "clueless_token";
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const jparse = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } };

  let uid = null, offline = false;
  const H = (window.HOST = { shared: { dare: [], conf: [] }, ready: null });

  async function api(path, opt) {
    opt = opt || {};
    const headers = { "content-type": "application/json" };
    const t = ls.get(TK);
    if (t) headers.authorization = "Bearer " + t;
    const r = await fetch(path, {
      method: opt.method || "GET", headers, signal: opt.signal,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) {
      const e = new Error(j.error || "Request failed");
      e.status = r.status;
      e.code = r.status === 503 ? "unavailable" : r.status === 429 ? "rate_limited" : "error";
      throw e;
    }
    return j;
  }

  // Each phone gets its own key automatically on first visit. Nothing for players to do.
  async function session() {
    if (ls.get(TK)) {
      try { uid = (await api("/api/auth", { method: "POST", body: { action: "me" } })).uid; return uid; }
      catch (e) { if (e.status !== 401) { offline = true; return null; } ls.set(TK, null); }
    }
    try {
      const d = await api("/api/auth", { method: "POST", body: { action: "device" } });
      ls.set(TK, d.token); uid = d.uid; return uid;
    } catch (e) { offline = true; return null; }
  }
  H.ready = session();
  H.online = () => !offline && !!uid;

  async function call(fn) {
    try { return await fn(); }
    catch (e) {
      if (e.status === 401) { ls.set(TK, null); await (H.ready = session()); return fn(); }
      throw e;
    }
  }

  // Ticked players live in one shared place, so the same name loads the same progress on any phone.
  const shared = (path) => path.replace(/^data\/users\/[^/]+\/(p_[a-z0-9_]+)$/, "data/users/group/$1");

  // ---- claude.use("db"): the small part of the Claude database API the game uses ----
  const snap = (id, data, exists) => ({ id, exists: !!exists, data: () => data });
  const db = {
    doc(path) {
      const p = shared(path);
      return {
        get: () => call(() => api("/api/doc?path=" + encodeURIComponent(p))).then((r) => snap(path.split("/").pop(), r.data, r.exists)),
        set: (data) => call(() => api("/api/doc", { method: "PUT", body: { path: p, data } })).then(() => { lbAt = 0; }),
      };
    },
    collection(coll) {
      const qy = { val: null, n: 500 };
      const o = {
        where(field, op, val) { qy.val = val; return o; },
        limit(n) { qy.n = n; return o; },
        get: () => call(() => api("/api/query?coll=" + encodeURIComponent(coll) + "&contains=" + encodeURIComponent(qy.val) + "&limit=" + qy.n))
          .then((r) => ({ docs: r.docs.map((d) => snap(d.id, d.data, true)) })),
      };
      return o;
    },
  };

  // ---- claude.use("sample"): AI through /api/ai ----
  const toPrompt = (input) => (typeof input === "string" ? input : (input || []).map((m) => m.content).join("\n\n"));
  function parseJSON(t) {
    t = String(t || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    try { return JSON.parse(t); } catch (e) {}
    const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw Object.assign(new Error("AI reply wasn't JSON"), { code: "error" });
  }
  async function sample(input, opts) {
    opts = opts || {};
    const r = await call(() => api("/api/ai", {
      method: "POST", signal: opts.signal,
      body: { prompt: toPrompt(input), tier: opts.modelTier === "quick" ? "quick" : "default", json: !!opts.__json },
    }));
    return { text: r.text, truncated: false };
  }
  sample.json = async (input, opts) => parseJSON((await sample(input, Object.assign({}, opts, { __json: true }))).text);

  // ---- claude.use("desktop"): "Install app" becomes the browser's Add to Home Screen ----
  let bip = null;
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); bip = e;
    ["appPref", "sideInstall", "appBtn"].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = false; });
    if (typeof window.syncSideApp === "function") window.syncSideApp();
  });
  const desktop = {
    install: {
      state: async () => (standalone() ? "installed" : bip ? "available" : "unavailable"),
      request: async () => {
        if (!bip) return "unavailable";
        bip.prompt();
        const c = await bip.userChoice.catch(() => ({}));
        bip = null;
        return c.outcome === "accepted" ? "installed" : "failed";
      },
    },
  };

  window.claude = {
    use: async (name) => {
      if (name === "desktop") return desktop;
      await H.ready;
      if (!H.online()) return null;
      if (name === "db") return db;
      if (name === "user") return { id: async () => uid };
      if (name === "sample") return sample;
      return null;
    },
  };

  // ---- Shared player list + avatars, so the same tiles show on every phone ----
  const RK = "data/users/group/roster";
  let rosterBusy = false, rosterT = null, rosterRemoved = [];
  const localRoster = () => ({ players: jparse(ls.get("iaw_players"), []), pcustom: jparse(ls.get("iaw_pcustom"), {}) });
  function mergeRoster(local, remote) {
    const removed = Array.from(new Set([].concat(remote.removed || [], rosterRemoved)));
    const byId = new Map(), names = new Set();
    [].concat(remote.players || [], local.players || []).forEach((p) => {
      if (!p || !p.id || !p.name || removed.includes(p.id) || byId.has(p.id)) return;
      const n = String(p.name).toLowerCase();
      if (names.has(n)) return; // same name added on two phones: keep one tile
      names.add(n); byId.set(p.id, p);
    });
    return { players: Array.from(byId.values()), pcustom: Object.assign({}, remote.pcustom || {}, local.pcustom || {}), removed };
  }
  let writingRoster = false;
  function applyRoster(m) {
    const before = ls.get("iaw_players") + "|" + ls.get("iaw_pcustom");
    writingRoster = true;
    ls.set("iaw_players", JSON.stringify(m.players)); ls.set("iaw_pcustom", JSON.stringify(m.pcustom));
    writingRoster = false;
    return before !== ls.get("iaw_players") + "|" + ls.get("iaw_pcustom");
  }
  async function syncRoster(push) {
    await H.ready; if (!H.online() || rosterBusy) return;
    rosterBusy = true;
    try {
      const r = await call(() => api("/api/doc?path=" + encodeURIComponent(RK)));
      const remote = (r.exists && r.data) || {};
      const m = mergeRoster(localRoster(), remote);
      const changed = applyRoster(m);
      if (push || JSON.stringify(m) !== JSON.stringify({ players: remote.players || [], pcustom: remote.pcustom || {}, removed: remote.removed || [] })) {
        await call(() => api("/api/doc", { method: "PUT", body: { path: RK, data: m } }));
      }
      if (changed) refreshTiles();
    } catch (e) {}
    rosterBusy = false;
  }
  function refreshTiles() {
    const land = document.getElementById("landing");
    if (land && !land.hidden && typeof window.renderLanding === "function") window.renderLanding();
    if (typeof window.renderLb === "function" && document.getElementById("lbCard")) window.renderLb();
  }
  // Notice when the game adds, removes or restyles a player, and share it.
  try {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      let gone = [];
      if (this === window.localStorage && k === "iaw_players" && !writingRoster) {
        const was = jparse(this.getItem(k), []).map((p) => p && p.id), now = jparse(v, []).map((p) => p && p.id);
        gone = was.filter((id) => id && !now.includes(id));
      }
      const out = orig.apply(this, arguments);
      if (this === window.localStorage && (k === "iaw_players" || k === "iaw_pcustom") && !writingRoster) {
        rosterRemoved = rosterRemoved.concat(gone);
        clearTimeout(rosterT); rosterT = setTimeout(() => syncRoster(true), 800);
      }
      return out;
    };
  } catch (e) {}

  // ---- Shared dares & confessions (7 Up 7 Down) ----
  const nick = () => { try { if (typeof acct !== "undefined" && acct && acct.nick && acct.nick !== "Me") return acct.nick; } catch (e) {} return null; };
  H.sharedList = (kind) => (H.shared[kind] || []).map((x) => x.t);
  H.loadShared = async () => {
    await H.ready; if (!H.online()) return;
    try {
      H.shared = await call(() => api("/api/shared"));
      const s = document.getElementById("s7Modal");
      if (s && !s.hidden && typeof window.s7RenderDeck === "function") window.s7RenderDeck();
    } catch (e) {}
  };
  H.addShared = async (kind, text) => {
    await H.ready; if (!H.online()) return;
    try { await call(() => api("/api/shared", { method: "POST", body: { kind, text, by: nick() } })); H.loadShared(); } catch (e) {}
  };
  H.delShared = async (kind, text) => {
    await H.ready; if (!H.online()) return;
    try { await call(() => api("/api/shared", { method: "DELETE", body: { kind, text } })); H.loadShared(); } catch (e) {}
  };

  // ---- Online scores for the leaderboard and the welcome-screen tiles ----
  let lbCache = null, lbAt = 0, lbBusy = null;
  function online() {
    if (lbCache && Date.now() - lbAt < 30000) return Promise.resolve(lbCache);
    if (lbBusy) return lbBusy;
    lbBusy = (async () => {
      await H.ready; if (!H.online()) return null;
      try { lbCache = (await call(() => api("/api/leaderboard"))).rows; lbAt = Date.now(); } catch (e) {}
      lbBusy = null; return lbCache;
    })();
    return lbBusy;
  }
  const curWho = () => { try { return typeof who !== "undefined" && who ? who : "me"; } catch (e) { return "me"; } };

  const CSS = `
  .hlbt{display:inline-flex;gap:4px}
  .hlbt button{font:400 11px var(--f-display,inherit);letter-spacing:.14em;padding:4px 8px;border:2px solid var(--ol,#1b1b1b);border-radius:8px;background:transparent;color:inherit;cursor:pointer}
  .hlbt button.on{background:var(--sun,#ffc53d);color:#1b1b1b}
  `;

  function wire() {
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

    // Me tab: say where progress is saved.
    if (typeof window.renderAcct === "function") {
      const orig = window.renderAcct;
      window.renderAcct = function () {
        orig.apply(this, arguments);
        const sub = document.getElementById("acSub"), stt = document.getElementById("acStat");
        if (stt && stt.textContent.indexOf("Open this in Claude") >= 0) stt.textContent = "Saved on this phone only. The server can't be reached right now.";
        if (sub && H.online() && sub.textContent.indexOf("synced to your account") >= 0) {
          const w = curWho();
          sub.textContent = w === "me" ? "Saved online for this phone." : "Saved online. Tick your name on any phone to carry on.";
        }
      };
    }

    // Welcome screen: show each player's online points on their tile.
    if (typeof window.renderLanding === "function") {
      const origL = window.renderLanding;
      const paint = (rows) => {
        if (!rows) return;
        const by = new Map(rows.map((r) => [r.player, r]));
        document.querySelectorAll("#lGrid .ptile[data-id]").forEach((t) => {
          const r = by.get(String(t.dataset.id).replace(/[^a-z0-9]/g, "")), sm = t.querySelector("small");
          if (!r || !sm || !r.played) return;
          let local = 0; try { local = (typeof pStats === "function" && (pStats(t.dataset.id) || {}).score) || 0; } catch (e) {}
          if (r.score <= local) return;
          const lv = typeof lvlOf === "function" ? "Lv " + lvlOf(r.score) + " · " : "";
          sm.textContent = sm.textContent.replace(/^(Lv \d+ · \d+ pts|New player)/, lv + r.score + " pts");
        });
      };
      window.renderLanding = function () {
        const out = origL.apply(this, arguments);
        paint(lbCache);
        online().then(paint);
        return out;
      };
    }

    // Home leaderboard: This phone | Friends (every phone).
    if (typeof window.renderLb === "function") {
      const origLb = window.renderLb;
      let tab = ls.get("clueless_lbtab") || "friends";
      const tabs = () => `<span class="hlbt"><button type="button" data-v="phone" class="${tab === "phone" ? "on" : ""}">THIS PHONE</button><button type="button" data-v="friends" class="${tab === "friends" ? "on" : ""}">FRIENDS</button></span>`;
      const bind = (box) => box.querySelectorAll(".hlbt button").forEach((b) => (b.onclick = () => {
        tab = b.dataset.v; ls.set("clueless_lbtab", tab); window.renderLb();
      }));
      window.renderLb = function () {
        const box = document.getElementById("lbCard");
        if (!box || !H.online() || tab === "phone") {
          origLb.apply(this, arguments);
          if (box && H.online()) { const h = box.querySelector(".lbh span"); if (h) h.outerHTML = tabs(); bind(box); }
          return;
        }
        const draw = (rows) => {
          const me = curWho().replace(/[^a-z0-9]/g, "");
          const pav = (id, n) => (typeof window.pAv === "function" ? window.pAv(id, n) : "");
          let html = `<div class="lbh"><b>LEADERBOARD</b>${tabs()}</div>`;
          if (!rows) html += `<p class="lbe">Loading…</p>`;
          else if (!rows.length) html += `<p class="lbe">No scores yet. Play a round to be first on the board.</p>`;
          else html += rows.slice(0, 10).map((x, i) =>
            `<div class="lbr${i === 0 && x.score > 0 ? " top" : ""}${x.player === me ? " me" : ""}" data-pid="${esc(x.player)}" data-sc="${x.score}" role="button" tabindex="0"><span class="n">${i + 1}</span>${pav(x.player, x.nick)}<b>${esc(x.nick)}</b><em>${x.score}</em></div>`
          ).join("");
          box.innerHTML = html; bind(box);
        };
        draw(lbCache);
        online().then((r) => { if (tab === "friends") draw(r || []); });
      };
    }

    H.ready.then(() => {
      if (!H.online()) return;
      syncRoster(false);
      H.loadShared();
      if (typeof window.renderAcct === "function") window.renderAcct();
      refreshTiles();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
