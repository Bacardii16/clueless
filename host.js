/* Clueless hosting layer.
   Gives the game the same "claude.use(...)" helpers it had on Claude, backed by this site's
   own API and database. Loaded before the game.

   How players work (v97): each player has a profile with a short PIN. A phone only shows the profiles
   unlocked on it. On a new phone, search your name and enter your PIN (profiles.js does that part).
   Progress is saved online per profile. The default "Me" player stays per phone (a guest). */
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
    // Never wait forever on a bad mobile connection: give up after 15 s.
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), opt.timeout || 15000);
    if (opt.signal) { if (opt.signal.aborted) ctl.abort(); else opt.signal.addEventListener("abort", () => ctl.abort(), { once: true }); }
    let r, j = {};
    try {
      r = await fetch(path, {
        method: opt.method || "GET", headers, signal: ctl.signal,
        body: opt.body ? JSON.stringify(opt.body) : undefined,
      });
      try { j = await r.json(); } catch (e) {}
    } catch (err) {
      const e = new Error(ctl.signal.aborted && !(opt.signal && opt.signal.aborted) ? "The connection is slow. Try again." : "No internet connection");
      e.status = 0; e.code = "unavailable"; throw e;
    } finally { clearTimeout(tm); }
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
  // Came back online after starting offline: connect again without a reload.
  window.addEventListener("online", () => { if (!uid) { offline = false; H.ready = session(); } });
  H.api = (path, opt) => call(() => api(path, opt));
  H.online = () => !offline && !!uid;
  // Last Seen (live hide and seek) talks to /api/hunt.
  H.hunt = async (b) => { await H.ready; return call(() => api("/api/hunt", { method: "POST", body: b })); };

  // ---- Game alerts (web push) ----
  let swReg = null;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").then((r) => (swReg = r)).catch(() => {});
  const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  H.push = {
    // "on" | "off" | "denied" | "install" (iPhone: add to Home Screen first) | "unsupported" | "nokey"
    async state() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isIOS && !((window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true) ? "install" : "unsupported";
      if (Notification.permission === "denied") return "denied";
      await H.ready; if (!H.online()) return "unsupported";
      try {
        const r = await call(() => api("/api/push"));
        if (!r.key) return "nokey";
        const reg = swReg || (await navigator.serviceWorker.ready);
        const sub = await reg.pushManager.getSubscription();
        return sub && r.on ? "on" : "off";
      } catch (e) { return "unsupported"; }
    },
    async on() {
      const r = await call(() => api("/api/push"));
      if (!r.key) throw new Error("Alerts aren't set up on the server yet");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Notifications are blocked for this site");
      const reg = swReg || (await navigator.serviceWorker.ready);
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(r.key) });
      await call(() => api("/api/push", { method: "POST", body: { action: "sub", sub: sub.toJSON(), test: true } }));
      return "on";
    },
    async off() {
      const reg = swReg || (await navigator.serviceWorker.ready);
      const sub = reg && (await reg.pushManager.getSubscription());
      await call(() => api("/api/push", { method: "POST", body: { action: "unsub", endpoint: sub ? sub.endpoint : undefined } }));
      if (sub) await sub.unsubscribe().catch(() => {});
      return "off";
    },
  };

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

  // ---- Avatar changes: profiles.js sends them to the server ----
  function refreshTiles() {
    const land = document.getElementById("landing");
    if (land && !land.hidden && typeof window.renderLanding === "function") window.renderLanding();
    if (typeof window.renderLb === "function" && document.getElementById("lbCard")) window.renderLb();
  }
  H.refreshTiles = refreshTiles;
  H.writing = false;
  try {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      const out = orig.apply(this, arguments);
      if (this === window.localStorage && k === "iaw_pcustom" && !H.writing && typeof H.onPcustom === "function") H.onPcustom();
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
  let lbCache = null, lbAt = 0, lbBusy = null, lbKey = "";
  // Shared leaderboard scope: one of your groups, or "friends".
  H.lbScope = () => { const sc = ls.get("clueless_lbscope") || ""; const g = (H.circle && H.circle.groups) || []; return g.some((x) => x.id === sc) || sc === "friends" ? sc : g[0] ? g[0].id : "friends"; };
  H.lbReset = () => { lbAt = 0; lbCache = null; };
  function online() {
    const pid = curWho(), key = pid + "|" + H.lbScope();
    if (key !== lbKey) { lbCache = null; lbAt = 0; }
    if (lbCache && Date.now() - lbAt < 30000) return Promise.resolve(lbCache);
    if (lbBusy) return lbBusy;
    lbBusy = (async () => {
      await H.ready; if (!H.online()) { lbBusy = null; return null; }
      if (!H.holds || !H.holds(pid)) { lbBusy = null; lbKey = key; lbCache = []; lbAt = Date.now(); return lbCache; }
      try {
        const r = await call(() => api("/api/leaderboard?pid=" + encodeURIComponent(pid) + "&gid=" + encodeURIComponent(H.lbScope())));
        lbCache = r.rows; H.champ = r.champ || null; lbAt = Date.now(); lbKey = key;
      } catch (e) {}
      lbBusy = null; return lbCache;
    })();
    return lbBusy;
  }
  const curWho = () => { try { return typeof who !== "undefined" && who ? who : "me"; } catch (e) { return "me"; } };

  const CSS = `
  .hlbt{display:inline-flex;gap:4px}
  .hlbt button{font:400 11px var(--f-display,inherit);letter-spacing:.14em;padding:4px 8px;border:2px solid var(--ol,#1b1b1b);border-radius:8px;background:transparent;color:inherit;cursor:pointer}
  .hlbt button.on{background:var(--sun,#ffc53d);color:#1b1b1b}
  .hlbs{display:flex;gap:6px;overflow-x:auto;margin:0 0 10px;padding:2px 0 4px;scrollbar-width:none}
  .hlbs::-webkit-scrollbar{display:none}
  .hlbs button{flex:none;font:800 12px var(--f-body,inherit);padding:6px 10px;border-radius:99px;border:2px solid var(--line,#ddd);background:var(--surface,#fff);color:inherit;cursor:pointer;white-space:nowrap}
  .hlbs button.on{border-color:var(--ol,#1b1b1b);background:var(--sun,#ffc53d);color:#1b1b1b}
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
          sub.textContent = w === "me" ? "Guest on this phone. Make a profile to save online." : "Saved online. Unlock your profile with your PIN on any phone to carry on.";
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
      let tab = ls.get("clueless_lbtab2") || "shared";
      const tabs = () => `<span class="hlbt"><button type="button" data-v="phone" class="${tab === "phone" ? "on" : ""}">PERSONAL</button><button type="button" data-v="shared" class="${tab === "shared" ? "on" : ""}">SHARED</button></span>`;
      const scopes = () => {
        const g = (H.circle && H.circle.groups) || [], cur = H.lbScope();
        return `<div class="hlbs">` + g.map((x) => `<button type="button" data-sc="${esc(x.id)}" class="${cur === x.id ? "on" : ""}">👥 ${esc(x.name)}</button>`).join("")
          + `<button type="button" data-sc="friends" class="${cur === "friends" ? "on" : ""}">🤝 Friends</button></div>`;
      };
      const bind = (box) => {
        box.querySelectorAll(".hlbt button").forEach((b) => (b.onclick = () => { tab = b.dataset.v; ls.set("clueless_lbtab2", tab); window.renderLb(); }));
        box.querySelectorAll(".hlbs button").forEach((b) => (b.onclick = () => { ls.set("clueless_lbscope", b.dataset.sc); window.renderLb(); }));
      };
      window.renderLb = function () {
        const box = document.getElementById("lbCard");
        if (!box || !H.online() || tab === "phone") {
          H.personalOnly = true;
          try { origLb.apply(this, arguments); } finally { H.personalOnly = false; }
          if (box && H.online()) { const h = box.querySelector(".lbh span"); if (h) h.outerHTML = tabs(); bind(box); }
          return;
        }
        if (!H.holds || !H.holds(curWho())) {
          box.innerHTML = `<div class="lbh"><b>LEADERBOARD</b>${tabs()}</div><p class="lbe">Make a profile (or unlock yours) to see your groups' and friends' leaderboards.</p>`;
          bind(box); return;
        }
        const nm = (x) => { try { if (typeof window.playersAll === "function" && window.playersAll().some((p) => p.id === x.player)) return window.playerName(x.player); } catch (e) {} return x.nick; };
        const draw = (rows) => {
          if (rows) rows = rows.map((x) => Object.assign({}, x, { nick: nm(x) }));
          const me = curWho().replace(/[^a-z0-9]/g, "");
          const pav = (id, n) => (typeof window.pAv === "function" ? window.pAv(id, n) : "");
          const wk = typeof window.lbSpan === "function" ? window.lbSpan() === "week" : false;
          const val = (x) => (wk ? x.week || 0 : x.score);
          let html = `<div class="lbh"><b>LEADERBOARD</b>${tabs()}</div>` + scopes() + (typeof window.lbSpanBar === "function" ? window.lbSpanBar() : "");
          if (wk && H.champ) html += `<p class="lbchamp">👑 Last week: <b>${esc(H.champ.nick)}</b> · ${H.champ.pts} pts</p>`;
          const list = rows ? rows.slice().sort((a, b) => val(b) - val(a)).filter((x) => !wk || val(x) > 0 || x.player === me) : null;
          if (!list) html += `<p class="lbe">Loading…</p>`;
          else if (!list.length) html += `<p class="lbe">${wk ? "Nobody's scored this week yet. Be first!" : H.lbScope() === "friends" ? "Add friends from your Me page to see them here." : "No scores yet. Play a round to be first on the board."}</p>`;
          else html += list.slice(0, 10).map((x, i) =>
            `<div class="lbr${i === 0 && val(x) > 0 ? " top" : ""}${x.player === me ? " me" : ""}" data-pid="${esc(x.player)}" data-sc="${x.score}" role="button" tabindex="0"><span class="n">${i + 1}</span>${pav(x.player, x.nick)}<b>${esc(x.nick)}${typeof window.crownOf === "function" ? window.crownOf(x.player) : ""}</b><em>${val(x)}</em></div>`
          ).join("");
          box.innerHTML = html; bind(box);
          if (typeof window.lbSpanBind === "function") window.lbSpanBind(box);
        };
        draw(lbCache);
        online().then((r) => { if (tab === "shared") draw(r || []); });
      };
    }

    H.ready.then(() => {
      if (!H.online()) return;
      H.loadShared();
      if (typeof window.renderAcct === "function") window.renderAcct();
      refreshTiles();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
