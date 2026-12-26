/* Clueless profiles (v97, website only).
   - A phone only shows the profiles unlocked on it, plus the "Me" guest.
   - New phone: "Find my profile", type your name, enter your PIN (1 to 4 of anything: number, letter, emoji).
   - Forgot PIN: a 6-digit code goes to the profile's recovery email.
   - Friends and people in your groups can see your profile. Nobody else can.
   Loaded after host.js; hooks into the game once the page has loaded. */
(function () {
  "use strict";
  const H = window.HOST;
  if (!H) return;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
  };
  const jp = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } };
  const E = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const P = (action, b) => H.api("/api/profile", { method: "POST", body: Object.assign({ action }, b || {}) });
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
  const pinLen = (p) => (seg ? [...seg.segment(p)].length : [...p].length);
  const cleanPin = (p) => String(p || "").normalize("NFC").replace(/\s+/g, "");

  H.profs = jp(ls.get("clueless_profs"), []).filter((p) => p && p.id);
  H.circle = null;
  H.mail = true;
  H.holds = (id) => !!id && H.profs.some((p) => p.id === id);
  const saveProfs = () => ls.set("clueless_profs", JSON.stringify(H.profs));
  const g = (name) => { try { return window.eval(name); } catch (e) { return undefined; } }; // game globals (let/const)
  const whoNow = () => g("who") || "me";
  const T = (t) => { try { window.toast(t); } catch (e) {} };
  const S = (k) => { try { const s = g("sfx"); s && s[k] && s[k](); } catch (e) {} };

  // Pending group invite from a link like /?join=KHAN-42
  try {
    const u = new URL(location.href), j = u.searchParams.get("join");
    if (j) { H.pendingJoin = j.toUpperCase().slice(0, 8); u.searchParams.delete("join"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
  } catch (e) {}

  // ---- Avatars and photos from the server go into the game's local avatar store ----
  function writePc() {
    const store = g("store"); if (!store) return;
    const all = store.get("pcustom", {}) || {};
    const put = (p) => {
      if (!p || !p.id) return;
      const av = p.av || {}, cur = Object.assign({}, all[p.id] || {});
      ["e", "f", "c"].forEach((k) => { if (av[k] != null) cur[k] = av[k]; else delete cur[k]; });
      if (p.photo) cur.ph = p.photo; else delete cur.ph;
      delete cur.n;
      all[p.id] = cur;
    };
    H.profs.forEach(put);
    if (H.circle) H.circle.people.filter((p) => p.visible).forEach(put);
    H.writing = true;
    try { store.set("pcustom", all); } finally { H.writing = false; }
  }
  // The game's avatar editor changed something: send it for profiles on this phone.
  let avT = null;
  H.onPcustom = () => {
    clearTimeout(avT);
    avT = setTimeout(() => {
      const store = g("store"); if (!store) return;
      const all = store.get("pcustom", {}) || {};
      H.profs.forEach((p) => {
        const c = all[p.id] || {}, av = {};
        ["e", "f", "c"].forEach((k) => { if (c[k] != null) av[k] = c[k]; });
        if (JSON.stringify(av) === JSON.stringify(p.av || {})) return;
        p.av = av; saveProfs();
        P("update", { pid: p.id, av }).catch((e) => T(e.message || "Couldn't save your avatar"));
      });
    }, 900);
  };

  async function loadMine() {
    await H.ready; if (!H.online()) return;
    try {
      const r = await P("mine");
      H.profs = r.profiles || []; H.mail = r.mail !== false; saveProfs();
    } catch (e) {}
  }
  async function loadCircle(pid) {
    pid = pid || whoNow();
    if (!H.holds(pid)) { H.circle = null; return; }
    try {
      const r = await P("circle", { pid });
      if (whoNow() !== pid) return;
      H.circle = r; ls.set("clueless_circle", JSON.stringify({ pid, r }));
      writePc(); refresh();
    } catch (e) { if (e.status === 403) { await loadMine(); refresh(); } }
  }
  H.loadCircle = loadCircle;
  (() => { const c = jp(ls.get("clueless_circle"), null); if (c && c.r && c.pid === (jp(ls.get("iaw_who"), null) || "me")) H.circle = c.r; })();

  function refresh() {
    H.lbReset && H.lbReset();
    try { if (typeof window.renderLb === "function" && document.getElementById("lbCard")) window.renderLb(); } catch (e) {}
    try { if (typeof window.renderPfList === "function") window.renderPfList(); } catch (e) {}
    try { if (typeof window.renderWho === "function") window.renderWho(); } catch (e) {}
    const land = document.getElementById("landing");
    if (land && !land.hidden && typeof window.renderLanding === "function") window.renderLanding();
    meRender();
  }

  function addProf(p) {
    H.profs = H.profs.filter((x) => x.id !== p.id).concat(p); saveProfs(); writePc();
  }
  async function enter(p, msg) {
    addProf(p);
    try { g("store") && g("store").set("bpwins", g("store").get("bpwins", {}) || {}); } catch (e) {}
    window.lPickSet && window.lPickSet(p.id);
    await window.choosePlayer(p.id);
    if (msg) T(msg);
    if (H.pendingJoin) setTimeout(joinPrompt, 600);
  }

  // ===================== Login screen =====================
  let mode = null, sel = null, findQ = "", sendInfo = null, searchT = null;
  function panelHTML() {
    const back = '<button type="button" class="ghost" data-hp="back">Back</button>';
    const pinIn = (id, ph) => `<div class="hpin"><input id="${id}" class="hin sec" type="text" maxlength="24" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${ph}" aria-label="${ph}"><button type="button" class="heye" data-hp="eye" aria-label="Show PIN">👁</button></div>`;
    const note = '<p class="hnote">PIN = 1 to 4 of anything: <b>7</b>, <b>ab</b>, <b>🐯🔥</b>, <b>x9😎</b>.</p>';
    if (mode === "find") return `<h3>🔑 Find my profile</h3><p class="hnote">On a new phone? Search your name, then enter your PIN.</p>
      <input id="hQ" class="hin" type="text" maxlength="16" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type your name" aria-label="Your name" value="${E(findQ)}">
      <div class="hres" id="hRes"></div>${back}`;
    if (mode === "pin") return `<h3>${hpAv(sel)} ${E(sel.name)}</h3><p class="hnote">Enter ${E(sel.name)}'s PIN.</p>
      <form data-hf="unlock">${pinIn("hPin", "PIN")}<button class="btn" type="submit">UNLOCK ▶</button></form>
      <button type="button" class="hlink" data-hp="forgot">Forgot PIN?</button>${back}`;
    if (mode === "claim") return `<h3>${hpAv(sel)} ${E(sel.name)}</h3>
      <p class="hnote"><b>${E(sel.name)}</b> doesn't have a PIN yet. If this is you, set one now. After that, nobody else can use it.</p>
      <form data-hf="claim">${pinIn("hPin", "New PIN")}${pinIn("hPin2", "Same PIN again")}${note}
      <input id="hMail" class="hin" type="email" maxlength="120" autocomplete="email" placeholder="Email for Forgot PIN (optional)" aria-label="Recovery email">
      <button class="btn" type="submit">SET PIN & PLAY ▶</button></form>${back}`;
    if (mode === "forgot") return `<h3>📧 Forgot PIN</h3>` + (sendInfo
      ? `<p class="hnote">We sent a 6-digit code to <b>${E(sendInfo)}</b>. Check spam too.</p>
        <form data-hf="reset"><div class="hinline"><input id="hCode" class="hin" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit code" aria-label="Code"><button type="button" class="ghost hpaste" data-hp="paste">📋 Paste</button></div>
        ${pinIn("hPin", "New PIN")}${pinIn("hPin2", "Same PIN again")}${note}<button class="btn" type="submit">RESET PIN & PLAY ▶</button></form>
        <button type="button" class="hlink" data-hp="resend">Send the code again</button>`
      : `<p class="hnote">We'll email a code to the recovery email saved on <b>${E(sel.name)}</b>.</p><button class="btn" type="button" data-hp="send">SEND CODE ✉️</button>`) + back;
    if (mode === "new") return `<h3>➕ New profile</h3>
      <form data-hf="create"><input id="hName" class="hin" type="text" maxlength="16" autocomplete="off" autocapitalize="words" placeholder="Your name" aria-label="Your name">
      ${pinIn("hPin", "Make a PIN")}${pinIn("hPin2", "Same PIN again")}${note}
      <input id="hMail" class="hin" type="email" maxlength="120" autocomplete="email" placeholder="Email for Forgot PIN (optional)" aria-label="Recovery email">
      <input id="hJoin" class="hin" type="text" maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="Group code from a friend (optional)" aria-label="Group code" value="${E(H.pendingJoin || "")}">
      <button class="btn" type="submit">CREATE PROFILE ▶</button></form>
      <p class="hnote">🔒 Only your friends and groups can see your profile. Your email is never shown to anyone.</p>${back}`;
    return "";
  }
  const hpAv = (p) => { try { return window.pAv(p.id, p.name); } catch (e) { return ""; } };
  function hp(m, opt) {
    mode = m; opt = opt || {};
    if (opt.sel) sel = opt.sel;
    if (m !== "forgot") sendInfo = null;
    const el = document.getElementById("hPanel"); if (!el) return;
    if (!m) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false; el.innerHTML = panelHTML();
    const lAved = document.getElementById("lAved"), lEdit = document.getElementById("lEdit");
    if (lAved) lAved.hidden = true; if (lEdit) lEdit.hidden = true;
    const f = el.querySelector("input"); if (f) setTimeout(() => { try { if (!howIsOpen()) f.focus(); } catch (e) {} }, 60);
    if (m === "find" && findQ) search();
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  H.hp = hp;
  async function search() {
    const box = document.getElementById("hRes"); if (!box) return;
    const q = findQ.trim();
    if (q.length < 2) { box.innerHTML = q ? '<p class="hnote">Keep typing…</p>' : ""; return; }
    box.innerHTML = '<p class="hnote">Searching…</p>';
    try {
      const r = await P("search", { q });
      if (findQ.trim() !== q || mode !== "find") return;
      box.innerHTML = r.results.length ? r.results.map((x) => `<button type="button" data-pick="${E(x.id)}" data-name="${E(x.name)}" data-claimed="${x.claimed ? 1 : 0}">
          <span class="pav sm" style="--pg:${window.pColor ? window.pColor(x.id) : "#7B61FF"}">${E((x.name || "?").slice(0, 1).toUpperCase())}</span><b>${E(x.name)}</b>
          <small>${H.holds(x.id) ? "Already on this phone" : x.claimed ? "" : "No PIN yet"}</small></button>`).join("")
        : `<p class="hnote">No profile called "${E(q)}". <button type="button" class="hlink" data-hp="new">Make a new one</button></p>`;
    } catch (e) { box.innerHTML = `<p class="hnote">${E(e.message || "Couldn't search right now")}</p>`; }
  }
  function pinPair(two) {
    const a = cleanPin((document.getElementById("hPin") || {}).value), b = two ? cleanPin((document.getElementById("hPin2") || {}).value) : a;
    if (!a) { T("Type a PIN"); S("err"); return null; }
    if (pinLen(a) > 4) { T("PIN is max 4 characters"); S("err"); return null; }
    if (two && a !== b) { T("The two PINs don't match"); S("err"); return null; }
    return a;
  }
  let busy = false;
  async function submit(kind) {
    if (busy) return; busy = true;
    const btn = document.querySelector("#hPanel form button[type=submit]"); if (btn) btn.disabled = true;
    try {
      if (kind === "unlock") {
        const pin = pinPair(false); if (pin == null) return;
        const r = await P("unlock", { id: sel.id, pin });
        if (r.needClaim) { hp("claim"); return; }
        await enter(r.profile, "Welcome back, " + r.profile.name + "!");
      } else if (kind === "claim") {
        const pin = pinPair(true); if (pin == null) return;
        const email = (document.getElementById("hMail") || {}).value || "";
        const r = await P("claim", { id: sel.id, pin, email: email.trim() || undefined });
        await enter(r.profile, "🔒 PIN set. " + r.profile.name + " is yours now!");
      } else if (kind === "reset") {
        const code = ((document.getElementById("hCode") || {}).value || "").replace(/\D/g, "");
        if (code.length !== 6) { T("Type the 6-digit code from the email"); S("err"); return; }
        const pin = pinPair(true); if (pin == null) return;
        const r = await P("recover_verify", { id: sel.id, code, pin });
        await enter(r.profile, "🔒 New PIN saved. Welcome back!");
      } else if (kind === "create") {
        const name = ((document.getElementById("hName") || {}).value || "").trim();
        if (name.replace(/[^A-Za-z0-9]/g, "").length < 2) { T("Name needs at least 2 letters"); S("err"); return; }
        const pin = pinPair(true); if (pin == null) return;
        const email = ((document.getElementById("hMail") || {}).value || "").trim();
        const code = ((document.getElementById("hJoin") || {}).value || "").trim();
        const r = await P("create", { name, pin, email: email || undefined });
        if (code) H.pendingJoin = code;
        await enter(r.profile, "🎉 Profile ready! Use your PIN to get in on any phone.");
      }
    } catch (e) { T(e.message || "Something went wrong"); S("err"); }
    finally { busy = false; const b2 = document.querySelector("#hPanel form button[type=submit]"); if (b2) b2.disabled = false; }
  }

  function wireLanding() {
    const grid = document.getElementById("lGrid"); if (!grid || document.getElementById("hPanel")) return;
    const panel = document.createElement("div");
    panel.id = "hPanel"; panel.className = "aved hpanel"; panel.hidden = true;
    // Row under the tiles: [Change avatar] [Find my profile]
    const edit0 = document.getElementById("lEdit");
    const row = document.createElement("div"); row.className = "hlrow"; row.id = "hLRow";
    grid.insertAdjacentElement("afterend", row);
    if (edit0) row.appendChild(edit0);
    row.insertAdjacentHTML("beforeend", '<button type="button" class="ledit hfindb" id="hFind">🔑 Find my profile</button><button type="button" class="ledit hfindb" id="hHowB">❓ How login works</button>');
    row.querySelector("#hHowB").addEventListener("click", (e) => { e.preventDefault(); S("tap"); howOpen(); });
    row.querySelector("#hFind").addEventListener("click", (e) => { e.preventDefault(); S("tap"); findQ = ""; hp(mode === "find" ? null : "find"); });
    row.insertAdjacentElement("afterend", panel);
    // My tiles: handle before the game's own grid click.
    grid.addEventListener("click", (e) => {
      const b = e.target.closest("#hFind,#hNew"); if (!b) { if (e.target.closest(".ptile[data-id]")) hp(null); return; }
      e.stopImmediatePropagation(); e.preventDefault(); S("tap");
      if (b.id === "hFind") { findQ = ""; hp("find"); } else hp("new");
    }, true);
    panel.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-hp],[data-pick]"); if (!b) return;
      if (b.dataset.pick) {
        S("tap");
        const p = { id: b.dataset.pick, name: b.dataset.name };
        if (H.holds(p.id)) { await enter(H.profs.find((x) => x.id === p.id)); return; }
        hp(b.dataset.claimed === "1" ? "pin" : "claim", { sel: p }); return;
      }
      const a = b.dataset.hp;
      if (a === "back") { S("tap"); hp(mode === "pin" || mode === "claim" ? "find" : mode === "forgot" ? "pin" : null); }
      else if (a === "eye") { const i = b.parentNode.querySelector("input"); i.classList.toggle("sec"); b.textContent = i.classList.contains("sec") ? "👁" : "🙈"; }
      else if (a === "forgot") { S("tap"); hp("forgot"); }
      else if (a === "paste") {
        try {
          const t = await navigator.clipboard.readText(), c = (String(t).match(/\d{6}/) || [])[0];
          if (c) { document.getElementById("hCode").value = c; S("tap"); const n = document.getElementById("hPin"); if (n) n.focus(); }
          else T("No 6-digit code copied yet");
        } catch (err) { T("Long-press the box and tap Paste"); }
      }
      else if (a === "new") { S("tap"); hp("new"); }
      else if (a === "send" || a === "resend") {
        if (busy) return; busy = true; b.disabled = true;
        try { const r = await P("recover_send", { id: sel.id }); sendInfo = r.sentTo; hp("forgot"); T("✉️ Code sent"); }
        catch (err) { T(err.message || "Couldn't send the code"); S("err"); }
        finally { busy = false; b.disabled = false; }
      }
    });
    panel.addEventListener("submit", (e) => { const f = e.target.closest("form[data-hf]"); if (!f) return; e.preventDefault(); submit(f.dataset.hf); });
    panel.addEventListener("input", (e) => {
      if (e.target.id !== "hQ") return;
      findQ = e.target.value; clearTimeout(searchT); searchT = setTimeout(search, 250);
    });
  }

  // ===================== Me page: Profile & privacy =====================
  function sheet(html) {
    const ov = document.getElementById("hSheet");
    document.getElementById("hSheetBody").innerHTML = html;
    ov.hidden = false;
    const f = ov.querySelector("input:not([type=file])"); if (f && !("ontouchstart" in window)) setTimeout(() => { try { f.focus(); } catch (e) {} }, 60);
  }
  const closeSheet = () => { const ov = document.getElementById("hSheet"); if (ov) ov.hidden = true; };
  const cur = () => H.profs.find((p) => p.id === whoNow());
  const pinField = (id, ph) => `<div class="hpin"><input id="${id}" class="hin sec" type="text" maxlength="24" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${ph}" aria-label="${ph}"><button type="button" class="heye" data-hs="eye" aria-label="Show PIN">👁</button></div>`;
  function meRender() {
    const card = document.getElementById("hMe"); if (!card) return;
    const p = cur();
    if (!p) {
      card.innerHTML = `<div class="label">Profile & privacy</div><p class="hnote">You're playing as a <b>guest</b> on this phone. Make a profile to save your progress online, join groups and add friends.</p>
        <div class="hbtns"><button type="button" class="btn" data-hm="new">CREATE PROFILE</button><button type="button" class="ghost" data-hm="find">🔑 I already have one</button><button type="button" class="ghost" data-hm="how">❓ How login works</button></div>`;
      return;
    }
    const C = H.circle || { groups: [], people: [] };
    const fr = C.people.filter((x) => x.friend === "ok").length, rin = C.people.filter((x) => x.friend === "in").length;
    const row = (k, ic, t, v) => `<button type="button" class="hrow" data-hm="${k}"><i>${ic}</i><span>${t}${v ? `<small>${v}</small>` : ""}</span><em>›</em></button>`;
    card.innerHTML = `<div class="label">Profile & privacy</div>
      <p class="hnote">🔒 Only your friends and people in your groups can see your profile, photo and stats.</p>
      ${row("photo", "📷", "Profile photo", p.photo ? "Using a photo" : "Add a real photo")}
      ${row("pin", "🔐", "Change PIN", "Used to get in on other phones")}
      ${row("email", "✉️", "Recovery email", p.email ? E(p.email) : "<b class='hwarn'>Not set. Add one so you can reset a forgotten PIN</b>")}
      ${row("groups", "👥", "Groups", C.groups.length ? C.groups.length + " group" + (C.groups.length > 1 ? "s" : "") + " · " + C.groups.map((x) => E(x.name)).join(", ") : "Create one or join with a code")}
      ${row("friends", "🤝", "Friends", fr + " friend" + (fr === 1 ? "" : "s") + (rin ? ` · <b class="hwarn">${rin} request${rin > 1 ? "s" : ""}</b>` : ""))}
      ${row("how", "❓", "How login works", "PINs, groups and getting back in")}
      ${row("signout", "📱", "Sign out on this phone", "Your profile stays safe online")}
      ${row("delete", "🗑️", "Delete profile", "Removes everything, forever")}`;
  }
  function wireMe() {
    const acct = document.getElementById("acctCard"); if (!acct || document.getElementById("hMe")) return;
    const card = document.createElement("div"); card.className = "card hme"; card.id = "hMe";
    acct.insertAdjacentElement("afterend", card);
    card.addEventListener("click", (e) => { const b = e.target.closest("[data-hm]"); if (b) { S("tap"); openSec(b.dataset.hm); } });
    const ov = document.createElement("div");
    ov.className = "overlay"; ov.id = "hSheet"; ov.hidden = true;
    ov.innerHTML = '<div class="modal hsheet" role="dialog" aria-modal="true"><button class="icon-btn hx" type="button" data-hs="close" aria-label="Close">✕</button><div id="hSheetBody"></div></div>';
    document.body.appendChild(ov);
    try { if (typeof window.navWatch === "function") window.navWatch(ov); } catch (e) {}
    ov.addEventListener("click", (e) => { if (e.target === ov) closeSheet(); else sheetClick(e); });
    ov.addEventListener("submit", (e) => { const f = e.target.closest("form[data-hs]"); if (!f) return; e.preventDefault(); sheetSubmit(f.dataset.hs, f); });
    ov.addEventListener("change", (e) => { if (e.target.id === "hFile") pickPhoto(e.target.files && e.target.files[0]); });
    ov.addEventListener("input", (e) => { if (e.target.id === "hFQ") { clearTimeout(searchT); searchT = setTimeout(friendSearch, 250); } });
    meRender();
  }
  function openSec(k) {
    if (k === "how") return howOpen();
    const p = cur();
    if (k === "new" || k === "find") { if (typeof window.openLanding === "function") window.openLanding(); setTimeout(() => hp(k), 50); return; }
    if (!p) return;
    if (k === "photo") return sheet(`<h2>Profile photo</h2><div class="hbig">${hpAv(p)}</div>
      <p class="hnote">Square photos look best. Only friends and your groups see it.</p>
      <label class="btn hfile">📷 ${p.photo ? "CHANGE PHOTO" : "CHOOSE A PHOTO"}<input id="hFile" type="file" accept="image/*" hidden></label>
      ${p.photo ? '<button type="button" class="ghost" data-hs="nophoto">Remove photo</button>' : ""}`);
    if (k === "pin") return sheet(`<h2>Change PIN</h2><form data-hs="pin">${pinField("hOld", "Current PIN")}${pinField("hNew1", "New PIN")}${pinField("hNew2", "Same new PIN again")}
      <p class="hnote">1 to 4 of anything: numbers, letters or emoji.</p><button class="btn" type="submit">SAVE NEW PIN</button></form>`);
    if (k === "email") return sheet(`<h2>Recovery email</h2><p class="hnote">Forgot your PIN? We email a code here. Nobody else ever sees it.${H.mail ? "" : " <b class='hwarn'>(Email sending isn't switched on yet.)</b>"}</p>
      <form data-hs="email"><input id="hEm" class="hin" type="email" maxlength="120" autocomplete="email" placeholder="${p.email ? E(p.email) : "you@gmail.com"}" aria-label="Email">
      ${pinField("hOld", "Your PIN")}<button class="btn" type="submit">SAVE EMAIL</button></form>
      ${p.email ? '<button type="button" class="ghost" data-hs="noemail">Remove email</button>' : ""}`);
    if (k === "groups") return groupsSheet();
    if (k === "friends") return friendsSheet();
    if (k === "signout") return sheet(`<h2>Sign out on this phone?</h2><p class="hnote">${E(p.name)} disappears from this phone. Your points and badges stay safe online. To come back, use "Find my profile" and your PIN.</p>
      <button type="button" class="btn" data-hs="signout">SIGN OUT</button><button type="button" class="ghost" data-hs="close">Cancel</button>`);
    if (k === "delete") return sheet(`<h2>Delete ${E(p.name)}?</h2><p class="hnote">This removes ${E(p.name)}'s points, badges, streaks, photo, groups and friends <b>for good</b>. It can't be undone.</p>
      <form data-hs="delete"><input id="hDelN" class="hin" type="text" maxlength="16" autocomplete="off" placeholder="Type ${E(p.name)} to confirm" aria-label="Type your name">
      ${pinField("hOld", "Your PIN")}<button class="btn hdanger" type="submit">DELETE FOREVER</button></form><button type="button" class="ghost" data-hs="close">Cancel</button>`);
  }
  function groupsSheet() {
    const C = H.circle || { groups: [] };
    sheet(`<h2>Groups</h2><p class="hnote">Everyone in a group shares a leaderboard and can see each other's profiles.</p>
      <div class="hlist">${C.groups.map((x) => `<div class="hitem"><div><b>${E(x.name)}</b><small>Code <code>${E(x.code)}</code> · ${x.members.length} player${x.members.length === 1 ? "" : "s"}</small></div>
        <button type="button" data-hs="invite" data-g="${E(x.id)}">📤 Invite</button><button type="button" data-hs="leave" data-g="${E(x.id)}">Leave</button></div>`).join("") || '<p class="hnote">No groups yet.</p>'}</div>
      <form data-hs="join" class="hinline"><input id="hGCode" class="hin" type="text" maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="Group code" aria-label="Group code"><button class="btn" type="submit">JOIN</button></form>
      <form data-hs="gnew" class="hinline"><input id="hGName" class="hin" type="text" maxlength="24" autocomplete="off" placeholder="New group name" aria-label="Group name"><button class="btn" type="submit">CREATE</button></form>`);
  }
  function friendsSheet() {
    const C = H.circle || { people: [] };
    const pp = (x) => `<span class="hfp" data-view="${E(x.id)}">${x.visible ? hpAv(x) : `<span class="pav sm" style="--pg:#9aa">${E(x.name.slice(0, 1).toUpperCase())}</span>`}<b>${E(x.name)}</b></span>`;
    const inn = C.people.filter((x) => x.friend === "in"), ok = C.people.filter((x) => x.friend === "ok"), out = C.people.filter((x) => x.friend === "out");
    sheet(`<h2>Friends</h2>
      ${inn.length ? `<div class="label">Requests</div><div class="hlist">${inn.map((x) => `<div class="hitem">${pp(x)}<button type="button" data-hs="fok" data-p="${E(x.id)}">✅ Accept</button><button type="button" data-hs="fno" data-p="${E(x.id)}">✕</button></div>`).join("")}</div>` : ""}
      <div class="label">Your friends · ${ok.length}</div><div class="hlist">${ok.map((x) => `<div class="hitem">${pp(x)}<button type="button" data-hs="fno" data-p="${E(x.id)}" data-arm="1">Remove</button></div>`).join("") || '<p class="hnote">No friends yet. Search below to add some.</p>'}</div>
      ${out.length ? `<div class="label">Waiting for them</div><div class="hlist">${out.map((x) => `<div class="hitem">${pp(x)}<button type="button" data-hs="fno" data-p="${E(x.id)}">Cancel</button></div>`).join("")}</div>` : ""}
      <div class="label">Add a friend</div><input id="hFQ" class="hin" type="text" maxlength="16" autocomplete="off" placeholder="Search their name" aria-label="Search a name"><div class="hres" id="hFRes"></div>`);
  }
  async function friendSearch() {
    const i = document.getElementById("hFQ"), box = document.getElementById("hFRes"); if (!i || !box) return;
    const q = i.value.trim(); if (q.length < 2) { box.innerHTML = ""; return; }
    try {
      const r = await P("search", { q }), C = H.circle || { people: [] }, me = whoNow();
      if (i.value.trim() !== q) return;
      box.innerHTML = r.results.filter((x) => x.id !== me).map((x) => {
        const c = C.people.find((y) => y.id === x.id), st = c && c.friend;
        return `<div class="hitem"><span class="hfp"><span class="pav sm" style="--pg:${window.pColor ? window.pColor(x.id) : "#7B61FF"}">${E(x.name.slice(0, 1).toUpperCase())}</span><b>${E(x.name)}</b></span>${
          st === "ok" ? "<small>Friends ✓</small>" : st === "out" ? "<small>Request sent</small>" : st === "in" ? `<button type="button" data-hs="fok" data-p="${E(x.id)}">✅ Accept</button>` : `<button type="button" data-hs="fadd" data-p="${E(x.id)}">➕ Add</button>`}</div>`;
      }).join("") || '<p class="hnote">Nobody with that name.</p>';
    } catch (e) { box.innerHTML = `<p class="hnote">${E(e.message)}</p>`; }
  }
  async function act(action, extra, after) {
    const p = cur(); if (!p || busy) return; busy = true;
    try {
      const r = await P(action, Object.assign({ pid: p.id }, extra || {}));
      if (r.groups) { H.circle = r; ls.set("clueless_circle", JSON.stringify({ pid: p.id, r })); writePc(); }
      if (r.profile) addProf(r.profile);
      after && after(r); refresh();
    } catch (e) { T(e.message || "Something went wrong"); S("err"); }
    finally { busy = false; }
  }
  function sheetClick(e) {
    const v = e.target.closest("[data-view]");
    if (v && !e.target.closest("button")) { openView(v.dataset.view); return; }
    const b = e.target.closest("[data-hs]"); if (!b || b.tagName === "FORM") return;
    const a = b.dataset.hs, p = cur();
    if (a === "close") { closeSheet(); return; }
    if (a === "eye") { const i = b.parentNode.querySelector("input"); i.classList.toggle("sec"); b.textContent = i.classList.contains("sec") ? "👁" : "🙈"; return; }
    if (b.dataset.arm && !b._armed) { b._armed = 1; b.textContent = "Tap again"; setTimeout(() => { b._armed = 0; b.textContent = "Remove"; }, 3000); return; }
    S("tap");
    if (a === "nophoto") act("update", { photo: null }, () => { T("Photo removed"); closeSheet(); });
    else if (a === "noemail") { const pin = cleanPin((document.getElementById("hOld") || {}).value); if (!pin) { T("Type your PIN first"); return; } act("update", { email: null, pin }, () => { T("Email removed"); closeSheet(); }); }
    else if (a === "invite") {
      const gr = (H.circle.groups || []).find((x) => x.id === b.dataset.g); if (!gr) return;
      const url = location.origin + "/?join=" + encodeURIComponent(gr.code), text = `Join my group "${gr.name}" on Clueless! Code: ${gr.code}`;
      if (navigator.share) navigator.share({ title: "Clueless", text, url }).catch(() => {});
      else if (navigator.clipboard) navigator.clipboard.writeText(text + " " + url).then(() => T("📋 Invite link copied"), () => T("Code: " + gr.code));
      else T("Code: " + gr.code);
    }
    else if (a === "leave") {
      if (!b._armed) { b._armed = 1; b.textContent = "Sure?"; setTimeout(() => { b._armed = 0; b.textContent = "Leave"; }, 3000); return; }
      act("group_leave", { gid: b.dataset.g }, () => { T("You left the group"); groupsSheet(); });
    }
    else if (a === "fadd") act("friend_add", { other: b.dataset.p }, () => { T("🤝 Friend request sent"); friendsSheet(); });
    else if (a === "fok") act("friend_ok", { other: b.dataset.p }, () => { T("🎉 You're friends now"); friendsSheet(); });
    else if (a === "fno") act("friend_no", { other: b.dataset.p }, () => { if (!document.getElementById("hSheet").hidden && document.querySelector("#hSheetBody h2") && /Friends/.test(document.querySelector("#hSheetBody h2").textContent)) friendsSheet(); else closeSheet(); });
    else if (a === "signout") {
      const id = p.id;
      act("forget", {}, async () => {
        H.profs = H.profs.filter((x) => x.id !== id); saveProfs(); H.circle = null; ls.set("clueless_circle", null);
        closeSheet(); await window.choosePlayer("me"); T("Signed out of " + p.name + " on this phone");
      });
    }
    else if (a === "joinyes") act("group_join", { code: H.pendingJoin }, (r) => { H.pendingJoin = null; T("👥 Joined " + ((r.joined && r.joined.name) || "the group")); closeSheet(); });
    else if (a === "joinno") { H.pendingJoin = null; closeSheet(); }
  }
  function sheetSubmit(k, f) {
    const p = cur(); if (!p) return;
    const v = (id) => ((document.getElementById(id) || {}).value || "");
    if (k === "pin") {
      const o = cleanPin(v("hOld")), a = cleanPin(v("hNew1")), b = cleanPin(v("hNew2"));
      if (!o || !a) { T("Fill in both PINs"); return; }
      if (pinLen(a) > 4) { T("PIN is max 4 characters"); return; }
      if (a !== b) { T("The new PINs don't match"); return; }
      act("update", { pin: o, newPin: a }, () => { T("🔐 New PIN saved"); closeSheet(); });
    } else if (k === "email") {
      const em = v("hEm").trim(), o = cleanPin(v("hOld"));
      if (!em) { T("Type an email"); return; } if (!o) { T("Type your PIN"); return; }
      act("update", { email: em, pin: o }, () => { T("✉️ Recovery email saved"); closeSheet(); });
    } else if (k === "join") {
      const c = v("hGCode").trim(); if (!c) { T("Type the group code"); return; }
      act("group_join", { code: c }, (r) => { T("👥 Joined " + ((r.joined && r.joined.name) || "the group")); groupsSheet(); });
    } else if (k === "gnew") {
      const n = v("hGName").trim(); if (n.length < 2) { T("Give the group a name"); return; }
      act("group_create", { name: n }, (r) => { T("👥 Group made! Code " + r.made.code); groupsSheet(); });
    } else if (k === "delete") {
      const o = cleanPin(v("hOld")), n = v("hDelN");
      if (n.trim().toLowerCase() !== p.name.toLowerCase()) { T("Type your name exactly to confirm"); return; }
      if (!o) { T("Type your PIN"); return; }
      const id = p.id;
      act("delete", { pin: o, confirm: n }, async () => {
        try {
          const pfx = typeof window.pfxOf === "function" ? window.pfxOf(id) : null;
          if (pfx && pfx !== "iaw_") Object.keys(localStorage).filter((k2) => k2.startsWith(pfx)).forEach((k2) => localStorage.removeItem(k2));
        } catch (e) {}
        H.profs = H.profs.filter((x) => x.id !== id); saveProfs(); H.circle = null; ls.set("clueless_circle", null);
        closeSheet(); await window.choosePlayer("me"); T("🗑️ " + p.name + " was deleted");
      });
    }
  }
  function pickPhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { T("Pick a photo"); return; }
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const c = document.createElement("canvas"), s = 160; c.width = s; c.height = s;
      const m = Math.min(img.width, img.height), x = (img.width - m) / 2, y = (img.height - m) / 2;
      c.getContext("2d").drawImage(img, x, y, m, m, 0, 0, s, s);
      let q = 0.82, d = c.toDataURL("image/jpeg", q);
      while (d.length > 55000 && q > 0.3) { q -= 0.12; d = c.toDataURL("image/jpeg", q); }
      act("update", { photo: d }, () => { T("📷 Photo saved"); closeSheet(); });
    };
    img.onerror = () => { URL.revokeObjectURL(url); T("Couldn't read that photo"); };
    img.src = url;
  }
  function joinPrompt() {
    if (!H.pendingJoin) return;
    if (!cur()) { T("Make or unlock a profile to join the group"); return; }
    sheet(`<h2>Join a group?</h2><p class="hnote">A friend invited you with code <b>${E(H.pendingJoin)}</b>. Members share a leaderboard and can see each other's profiles.</p>
      <button type="button" class="btn" data-hs="joinyes">JOIN GROUP</button><button type="button" class="ghost" data-hs="joinno">Not now</button>`);
  }

  // Someone else's profile card (friends and group mates only).
  async function openView(id) {
    const p = cur(); if (!p) return;
    try {
      const v = await P("view", { pid: p.id, of: id });
      const C = H.circle || { people: [] }, c = C.people.find((x) => x.id === id), st = c && c.friend;
      const lvl = typeof window.lvlOf === "function" ? window.lvlOf(v.score) : 1, rank = typeof window.rankOf === "function" ? window.rankOf(lvl) : "";
      const B = g("BADGES") || [], got = B.filter((x) => v.badges.includes(x.id));
      const bd = typeof window.bdgHTML === "function" ? got.map((x) => window.bdgHTML(x, false)).join("") : "";
      sheet(`<div class="hview">${hpAv(v)}<h2>${E(v.name)}</h2><p class="hnote">Lv ${lvl}${rank ? " · " + E(rank) : ""}</p>
        <div class="pfstats">${[["Points", v.score], ["Wins", v.wins], ["Played", v.played], ["Win rate", (v.played ? Math.round(v.wins / v.played * 100) : 0) + "%"], ["Best streak", v.best], ["Daily streak", v.streak]].map(([k, n]) => `<div><b>${n}</b><span>${k}</span></div>`).join("")}</div>
        <div class="label">Badges · ${got.length}</div>${got.length ? `<div class="pfbdg">${bd}</div>` : '<p class="hnote">No badges yet.</p>'}
        ${st === "ok" ? "<p class='hnote'>🤝 You're friends</p>" : st === "in" ? `<button type="button" class="btn" data-hs="fok" data-p="${E(id)}">✅ ACCEPT FRIEND REQUEST</button>` : st === "out" ? "<p class='hnote'>Friend request sent</p>" : `<button type="button" class="btn" data-hs="fadd" data-p="${E(id)}">➕ ADD FRIEND</button>`}</div>`);
    } catch (e) { T(e.message || "This profile is private"); }
  }

  // ===================== "How login works": five short animated cards =====================
  // Opens by itself once per phone, the first time someone sees the login screen. Reopen it there or on the Me page.
  const pavH = (l, c) => `<span class="hwav" style="--c:${c}">${l}</span>`;
  const HOWTO = [
    ["#FF5FA2", "Names have PINs now", "Anyone could tap your name before. Now your profile has a <b>secret PIN</b>, so nobody else can play as you.",
      `<div class="hw1"><div class="hwtile">${pavH("R", "#7B61FF")}<b>Riya</b><i class="hwlock">🔒</i></div><i class="hwtap">👆</i><div class="hwpin"><u>🐯</u><u>7</u><u>x</u></div><i class="hwok">✅</i></div>`],
    ["#4D7CFE", "Played before?", "Your old points are still there. Tap <b>🔑 Find my profile</b>, type your name and enter your PIN. <b>No PIN yet?</b> Set one and it's yours.",
      `<div class="hw2"><div class="hwbtn">🔑 Find my profile</div><div class="hwbox"><span>Riya</span></div><div class="hwrow">${pavH("R", "#7B61FF")}<b>Riya</b><small>No PIN yet</small></div><i class="hwtap">👆</i></div>`],
    ["#2BD67B", "New here?", "Tap <b>New profile</b>, pick a name and make a PIN: <b>1 to 4 of anything</b>. Numbers, letters, even emoji.",
      `<div class="hw3"><div class="hwtile hwnew">${pavH("+", "#2BD67B")}<b>New profile</b></div><i class="hwtap">👆</i><div class="hwpin"><u>4</u><u>k</u><u>🔥</u><u>😎</u></div><i class="hwok">🎉</i></div>`],
    ["#FF9F43", "Forgot your PIN?", "Tap <b>Forgot PIN?</b> and we email you a 6-digit code. It needs your email first, so add it in <b>Me → Recovery email</b>.",
      `<div class="hw4"><i class="hwmail">✉️</i><div class="hwcode">${[..."482915"].map((d, i) => `<u style="--i:${i}">${d}</u>`).join("")}</div><i class="hwok">🔓</i></div>`],
    ["#9B7BFF", "Where did everyone go?", "Profiles are private now. You only see <b>friends and your groups</b>. Got a group code? Join in <b>Me → Groups</b>.",
      `<div class="hw5"><div class="hwppl">${[["A", "#FF7A59"], ["S", "#2BB3FF"], ["K", "#2BD67B"]].map(([l, c], i) => `<div style="--i:${i}">${pavH(l, c)}<i>🔒</i></div>`).join("")}</div><div class="hwgc"><small>GROUP CODE</small><b>KHAN-42</b></div></div>`],
  ];
  let hwI = 0, hwBack = null, started = false;
  function howOpen() {
    let ov = document.getElementById("hHow");
    if (!ov) {
      ov = document.createElement("div"); ov.className = "overlay"; ov.id = "hHow"; ov.hidden = true;
      ov.innerHTML = '<div class="modal hhow" role="dialog" aria-modal="true" aria-labelledby="hwT" tabindex="-1"><div class="hwstage" id="hwStage" aria-hidden="true"></div><div class="hwtxt" aria-live="polite"><h2 id="hwT"></h2><p id="hwP"></p></div><div class="hwdots" id="hwDots"></div><button type="button" class="btn" id="hwNext"></button><button type="button" class="ghost" id="hwPrev"></button></div>';
      document.body.appendChild(ov);
      try { if (typeof window.navWatch === "function") window.navWatch(ov); } catch (e) {}
      document.getElementById("hwDots").innerHTML = HOWTO.map((c, i) => `<button type="button" data-i="${i}" aria-label="Card ${i + 1} of ${HOWTO.length}"></button>`).join("");
      const go = (i) => { if (i >= HOWTO.length) return howClose(); if (i < 0) return; hwI = i; S("tap"); howDraw(); };
      document.getElementById("hwNext").addEventListener("click", () => go(hwI + 1));
      document.getElementById("hwPrev").addEventListener("click", () => (hwI ? go(hwI - 1) : howClose()));
      document.getElementById("hwDots").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) go(+b.dataset.i); });
      let x0 = null, y0 = 0;
      ov.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
      ov.addEventListener("touchend", (e) => {
        if (x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
        if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        if (dx < 0) { if (hwI < HOWTO.length - 1) go(hwI + 1); } else go(hwI - 1);
      }, { passive: true });
      // Keep Enter and Escape away from the login screen underneath.
      ov.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") howClose(); else if (e.key === "ArrowRight" && hwI < HOWTO.length - 1) go(hwI + 1); else if (e.key === "ArrowLeft") go(hwI - 1);
      });
      // Closed by the button, Escape or the phone's Back button: either way, don't open by itself again.
      new MutationObserver(() => { if (ov.hidden) { ls.set("clueless_howto", "1"); document.getElementById("hwStage").innerHTML = ""; if (hwBack && hwBack.focus && document.contains(hwBack)) try { hwBack.focus({ preventScroll: true }); } catch (e) {} hwBack = null; } }).observe(ov, { attributes: true, attributeFilter: ["hidden"] });
    }
    const a = document.activeElement; hwBack = a && a.tagName === "BUTTON" ? a : null; if (a && a.blur) a.blur();
    hwI = 0; ov.hidden = false; howDraw();
  }
  function howDraw() {
    const [c, t, p, art] = HOWTO[hwI], last = hwI === HOWTO.length - 1, st = document.getElementById("hwStage");
    st.style.setProperty("--hwc", c); st.innerHTML = art; // fresh markup restarts the animation
    document.getElementById("hwT").textContent = t; document.getElementById("hwP").innerHTML = p;
    document.getElementById("hwNext").textContent = last ? "GOT IT ✓" : "NEXT ▶";
    document.getElementById("hwPrev").textContent = hwI ? "Back" : "Skip";
    document.querySelectorAll("#hwDots button").forEach((b, i) => { b.classList.toggle("on", i === hwI); b.setAttribute("aria-current", i === hwI ? "step" : "false"); });
    try { document.querySelector("#hHow .hhow").focus({ preventScroll: true }); } catch (e) {}
  }
  const howClose = () => { const ov = document.getElementById("hHow"); if (ov && !ov.hidden) { S("tap"); ov.hidden = true; } };
  const howIsOpen = () => { const ov = document.getElementById("hHow"); return !!ov && !ov.hidden; };
  function howAuto() {
    const land = document.getElementById("landing"), sh = document.getElementById("hSheet");
    if (ls.get("clueless_howto") || howIsOpen() || !land || land.hidden || (sh && !sh.hidden) || (H.pendingJoin && cur())) return;
    howOpen();
  }
  H.howOpen = howOpen;

  const CSS = `
  #hHow{z-index:95}
  .modal.hhow{outline:none;width:min(400px,100%);padding:0 0 16px;overflow:hidden;text-align:center;display:block}
  .hhow .hwstage{position:relative;height:210px;background:var(--hwc);border-bottom:3px solid var(--ol,#1b1b1b);overflow:hidden;color:#1b1b1b}
  .hhow .hwstage::before{content:"";position:absolute;left:50%;top:50%;width:640px;height:640px;margin:-320px 0 0 -320px;border-radius:50%;background:repeating-conic-gradient(rgba(255,255,255,.17) 0 9deg,transparent 9deg 18deg)}
  .hwstage>div{position:absolute;inset:0}
  .hwstage i{font-style:normal;font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
  .hwtxt{padding:16px 20px 0;min-height:152px;box-sizing:border-box}
  .hhow .hwtxt h2{margin:0 0 8px;font:400 29px/1.05 var(--f-display);text-transform:uppercase}
  .hwtxt p{margin:0;font-size:16px;font-weight:600;line-height:1.45;color:var(--ink)}
  .hwtxt p b{font-weight:800}
  .hwdots{display:flex;justify-content:center;gap:2px;margin:8px 0 6px}
  .hwdots button{width:28px;height:28px;padding:0;background:none;border:0;display:grid;place-items:center}
  .hwdots button::before{content:"";width:10px;height:10px;border-radius:50%;background:var(--surface-2);border:2px solid var(--ol,#1b1b1b);box-sizing:border-box;transition:width .2s}
  .hwdots button.on::before{width:24px;border-radius:6px;background:var(--sun,#FFC53D)}
  .hhow>.btn{width:calc(100% - 40px);margin:0 20px}
  .hhow>.ghost{width:calc(100% - 40px);margin:8px 20px 0}
  .hwav{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:var(--c);color:#fff;border:3px solid #1b1b1b;font:400 22px/1 var(--f-display);box-sizing:border-box}
  .hwtile{position:absolute;left:50%;top:22px;width:104px;margin-left:-52px;height:98px;box-sizing:border-box;background:#fff;border:3px solid #1b1b1b;border-radius:18px;box-shadow:4px 4px 0 #1b1b1b;display:grid;justify-items:center;align-content:center;gap:5px}
  .hwtile b{font:400 17px/1 var(--f-display)}
  .hwtile.hwnew{border-style:dashed}.hwnew .hwav{font-size:38px;line-height:.8;padding-bottom:5px}.hwtile.hwnew b{font-size:15px}
  .hwlock{position:absolute;right:-16px;top:-14px;font-size:34px}
  .hwtap{position:absolute;font-size:38px;left:50%;top:50%;z-index:3;filter:drop-shadow(2px 3px 0 rgba(0,0,0,.25))}
  .hwok{position:absolute;right:26px;bottom:18px;font-size:44px}
  .hwpin{position:absolute;left:0;right:0;bottom:20px;display:flex;justify-content:center;gap:7px}
  .hwpin u,.hwcode u{text-decoration:none;display:grid;place-items:center;width:40px;height:44px;box-sizing:border-box;background:#fff;border:3px solid #1b1b1b;border-radius:11px;box-shadow:2px 2px 0 #1b1b1b;font:400 21px/1 var(--f-display),"Apple Color Emoji","Noto Color Emoji",sans-serif}
  .hwbtn{position:absolute;left:50%;top:20px;width:210px;margin-left:-105px;box-sizing:border-box;background:#FFC53D;border:3px solid #1b1b1b;border-radius:13px;box-shadow:3px 3px 0 #1b1b1b;font-weight:800;font-size:15px;padding:9px 4px}
  .hwbox{position:absolute;left:50%;top:78px;width:230px;margin-left:-115px;height:44px;box-sizing:border-box;background:#fff;border:3px solid #1b1b1b;border-radius:12px;text-align:left;padding:8px 12px;font:800 17px/22px var(--f-body,inherit)}
  .hwbox span{display:inline-block;overflow:hidden;white-space:nowrap;vertical-align:top;border-right:2.5px solid #1b1b1b;width:2.5em}
  .hwrow{position:absolute;left:50%;top:132px;width:230px;margin-left:-115px;height:56px;box-sizing:border-box;background:#fff;border:3px solid #1b1b1b;border-radius:14px;box-shadow:3px 3px 0 #1b1b1b;display:flex;align-items:center;gap:9px;padding:0 10px;text-align:left}
  .hwrow .hwav{width:34px;height:34px;font-size:16px;flex:none}.hwrow b{flex:1;font:400 18px/1 var(--f-display)}.hwrow small{font-weight:800;font-size:12px;color:#555}
  .hwmail{position:absolute;left:50%;top:14px;margin-left:-44px;font-size:78px;line-height:1.15}
  .hwcode{position:absolute;left:0;right:0;bottom:26px;display:flex;justify-content:center;gap:5px}.hwcode u{width:36px}
  .hw4 .hwok{right:22px;top:22px;bottom:auto}
  .hwppl{position:absolute;left:0;right:0;top:26px;display:flex;justify-content:center;gap:16px}
  .hwppl>div{position:relative}.hwppl .hwav{width:64px;height:64px;font-size:30px}.hwppl i{position:absolute;inset:0;display:grid;place-items:center;font-size:34px}
  .hwgc{position:absolute;left:50%;bottom:20px;width:170px;margin-left:-85px;box-sizing:border-box;background:#FFC53D;border:3px solid #1b1b1b;border-radius:14px;box-shadow:3px 3px 0 #1b1b1b;padding:7px 6px 8px}
  .hwgc small{display:block;font-weight:800;font-size:10.5px;letter-spacing:.08em}.hwgc b{font:400 25px/1.05 var(--f-display);letter-spacing:.05em}
  /* The resting state above is the finished picture, so it still makes sense with animations off. */
  .hw1 .hwtap,.hw3 .hwtap,.hw2 .hwtap,.hwppl i{opacity:0}
  @media (prefers-reduced-motion:no-preference){
  .hwstage *{animation-duration:5s;animation-iteration-count:infinite;animation-timing-function:ease-in-out;animation-fill-mode:backwards}
  .hw1 .hwtap{animation-name:hw1t}.hw1 .hwtile{animation-name:hw1s}.hw1 .hwlock{animation-name:hw1l}
  .hw1 .hwpin u:nth-child(1){animation-name:hwp1}.hw1 .hwpin u:nth-child(2){animation-name:hwp2}.hw1 .hwpin u:nth-child(3){animation-name:hwp3}.hw1 .hwok,.hw3 .hwok{animation-name:hwok}
  .hw3 .hwtap{animation-name:hw3t}.hw3 .hwtile{animation-name:hw3s}
  .hw3 .hwpin u:nth-child(1){animation-name:hwp0}.hw3 .hwpin u:nth-child(2){animation-name:hwp1}.hw3 .hwpin u:nth-child(3){animation-name:hwp2}.hw3 .hwpin u:nth-child(4){animation-name:hwp3}
  .hw2 .hwbtn{animation-name:hw2b}.hw2 .hwbox{animation-name:hw2x}.hw2 .hwbox span{animation-name:hw2y;animation-timing-function:steps(4)}.hw2 .hwrow{animation-name:hw2r}.hw2 .hwtap{animation-name:hw2t}
  .hw4 .hwmail{animation-name:hw4m}.hw4 .hwcode u{animation-name:hw4c;animation-delay:calc(var(--i)*.13s)}.hw4 .hwok{animation-name:hwok}
  .hwppl .hwav{animation-name:hw5p;animation-delay:calc(var(--i)*.12s)}.hwppl i{animation-name:hw5l;animation-delay:calc(var(--i)*.12s)}.hwgc{animation-name:hw5g}
  }
  @keyframes hw1t{0%{opacity:0;transform:translate(60px,60px)}10%,20%{opacity:1;transform:translate(6px,-14px)}15%{opacity:1;transform:translate(6px,-14px) scale(.8)}32%,100%{opacity:0;transform:translate(70px,50px)}}
  @keyframes hw1s{0%,16%{transform:none}18%,24%{transform:translateX(-7px) rotate(-3deg)}21%,27%{transform:translateX(7px) rotate(3deg)}30%,100%{transform:none}}
  @keyframes hw1l{0%,14%{opacity:0;transform:scale(2.4)}20%,100%{opacity:1;transform:none}}
  @keyframes hwp0{0%,28%{opacity:0;transform:scale(.3)}33%,100%{opacity:1;transform:none}}
  @keyframes hwp1{0%,38%{opacity:0;transform:scale(.3)}43%,100%{opacity:1;transform:none}}
  @keyframes hwp2{0%,47%{opacity:0;transform:scale(.3)}52%,100%{opacity:1;transform:none}}
  @keyframes hwp3{0%,56%{opacity:0;transform:scale(.3)}61%,100%{opacity:1;transform:none}}
  @keyframes hwok{0%,66%{opacity:0;transform:scale(.2) rotate(-40deg)}73%{opacity:1;transform:scale(1.25)}78%,100%{opacity:1;transform:none}}
  @keyframes hw3t{0%{opacity:0;transform:translate(60px,60px)}10%,20%{opacity:1;transform:translate(4px,-20px)}15%{opacity:1;transform:translate(4px,-20px) scale(.8)}30%,100%{opacity:0;transform:translate(60px,50px)}}
  @keyframes hw3s{0%,12%,20%,100%{transform:none}16%{transform:scale(.92)}}
  @keyframes hw2b{0%,8%,16%,100%{transform:none}12%{transform:scale(.93)}}
  @keyframes hw2x{0%,14%{opacity:0;transform:translateY(-12px)}20%,100%{opacity:1;transform:none}}
  @keyframes hw2y{0%,24%{width:0}44%,100%{width:2.5em}}
  @keyframes hw2r{0%,47%{opacity:0;transform:translateY(16px)}53%,68%{opacity:1;transform:none}71%{opacity:1;transform:scale(.94)}75%,100%{opacity:1;transform:none;background:#C9F7DC}}
  @keyframes hw2t{0%{opacity:0;transform:translate(70px,20px)}7%,15%{opacity:1;transform:translate(40px,-62px)}22%,56%{opacity:0;transform:translate(80px,0)}64%,72%{opacity:1;transform:translate(30px,48px)}80%,100%{opacity:0;transform:translate(80px,60px)}}
  @keyframes hw4m{0%{opacity:0;transform:translate(-190px,30px) rotate(-22deg)}16%{opacity:1;transform:none}20%{transform:rotate(9deg)}24%{transform:rotate(-7deg)}28%,100%{opacity:1;transform:none}}
  @keyframes hw4c{0%,30%{opacity:0;transform:translateY(-46px) scale(.3)}37%{opacity:1;transform:translateY(5px)}41%,100%{opacity:1;transform:none}}
  @keyframes hw5p{0%,8%{filter:none;transform:none}18%,54%{filter:grayscale(1) brightness(.75);transform:scale(.86)}62%{filter:none;transform:scale(1.14)}68%,100%{filter:none;transform:none}}
  @keyframes hw5l{0%,10%{opacity:0;transform:scale(2)}18%,52%{opacity:1;transform:none}58%,100%{opacity:0;transform:scale(1.6)}}
  @keyframes hw5g{0%,34%{opacity:0;transform:translateY(60px)}42%,48%{opacity:1;transform:none}52%{transform:scale(1.1)}56%,100%{opacity:1;transform:none}}
  @media (max-height:640px){.hhow .hwstage{height:196px}.hwtxt{min-height:140px;padding-top:12px}.hhow .hwtxt h2{font-size:26px}.hwtxt p{font-size:15px}}
  .hpanel{display:grid;gap:10px}
  .hpanel h3{margin:0}
  .hin{width:100%;box-sizing:border-box;height:50px;border-radius:14px;border:2.5px solid var(--line);background:var(--surface);padding:0 14px;font:700 17px var(--f-body,inherit);color:var(--ink)}
  .hin:focus{outline:none;border-color:var(--indigo)}
  .hin.sec{-webkit-text-security:disc}
  .hpin{position:relative}
  .hpin .hin{padding-right:52px;letter-spacing:.12em}
  .heye{position:absolute;right:6px;top:5px;width:40px;height:40px;border-radius:10px;background:var(--surface-2);font-size:18px}
  .hpanel form,.hsheet form{display:grid;gap:10px}
  .hnote{font-size:13px;font-weight:600;color:var(--muted);margin:0;line-height:1.45;text-align:left}
  .hlink{background:none;border:0;padding:4px 0;font-weight:800;font-size:14px;color:var(--indigo-t,var(--indigo));text-decoration:underline;cursor:pointer;justify-self:start}
  .hres{display:grid;gap:8px}
  .hres:empty{display:none}
  .hres>button{display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:14px;background:var(--surface-2);text-align:left;color:var(--ink)}
  .hres>button b{flex:1;font:400 17px var(--f-display)}
  .hres small,.hitem small{font-size:11px;font-weight:800;color:var(--muted)}
  .pav.sm{width:34px;height:34px;font-size:14px;flex:none}
  .pav.ph{overflow:hidden;padding:0;background:var(--pg)}
  .pav.ph img{width:100%;height:100%;object-fit:cover;display:block}
  .ptile.hx{border-style:dashed;border-color:var(--line)}
  .hlrow{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin:14px 0 0}
  .hlrow .ledit{margin:0;display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap;padding:0 12px;font-size:13px}
  .hlrow .ledit[hidden]{display:none}
  #landing #lGrid{display:flex;flex-wrap:wrap;justify-content:center;--lg:12px;gap:var(--lg)}
  #landing #lGrid>.ptile{flex:0 0 calc((100% - 2 * var(--lg)) / 3);height:auto}
  @media (max-width:480px){#landing #lGrid{--lg:10px}}
  @media (min-width:640px){#landing #lGrid>.ptile{flex-basis:calc((100% - 3 * var(--lg)) / 4)}}
  .hlrow .hfindb{color:var(--ink)}
  #landing .ptile .pav.hplus{font-size:44px;font-weight:400;line-height:1}
  .hme{display:grid;gap:8px;text-align:left;padding:16px}
  .hme .label{margin:0}
  .hrow{display:flex;align-items:center;gap:12px;width:100%;padding:11px 12px;border-radius:14px;background:var(--surface-2);text-align:left;color:var(--ink)}
  .hrow i{font-style:normal;font-size:20px;width:26px;text-align:center;flex:none}
  .hrow span{flex:1;min-width:0;font-weight:800;font-size:15px}
  .hrow small{display:block;font-size:12px;font-weight:600;color:var(--muted);margin-top:2px;overflow-wrap:anywhere;line-height:1.35}
  .hrow{min-width:0;max-width:100%;box-sizing:border-box}
  .hrow em{flex:none}
  .hrow em{font-style:normal;font-size:22px;color:var(--muted)}
  .hwarn{color:#E0322B}
  .hbtns{display:grid;gap:0}
  .modal.hsheet{text-align:left;display:grid;gap:12px;width:min(440px,100%)}
  .modal.hsheet h2{margin:0 40px 0 0;font:400 28px/1.05 var(--f-display);text-align:left}
  .hsheet .label{margin:6px 0 0}
  .hsheet>.hx{position:absolute;top:14px;right:14px}
  .hbig{display:grid;place-items:center}
  .hbig .pav,.hview>.pav{width:112px;height:112px;font-size:40px}
  .hview{display:grid;gap:10px;justify-items:center;text-align:center}
  .hview h2{margin:0!important}
  .hview .pfstats,.hview .pfbdg{width:100%}
  .hfile{display:grid;place-items:center;cursor:pointer}
  .hlist{display:grid;gap:8px}
  .hitem{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;border-radius:14px;background:var(--surface-2)}
  .hitem>div{flex:1 1 160px;min-width:0}
  .hitem>div b{display:block;font:400 17px var(--f-display);overflow-wrap:anywhere}
  .hitem code{font:800 12px ui-monospace,monospace;background:var(--surface);padding:1px 5px;border-radius:6px}
  .hitem button{flex:none;height:34px;padding:0 10px;border-radius:10px;background:var(--surface);box-shadow:0 2px 0 var(--line);font-weight:800;font-size:13px;color:var(--ink)}
  .hfp{flex:1;min-width:0;display:flex;align-items:center;gap:8px;cursor:pointer}
  .hfp .pav{width:34px;height:34px;font-size:14px;flex:none}
  .hfp b{font:400 17px var(--f-display);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .hinline{display:flex!important;gap:8px}
  .hinline .hin{flex:1;min-width:0}
  .hinline .btn{width:auto;padding:0 16px;height:50px;font-size:17px}
  .hinline .hpaste{width:auto;flex:none;height:50px;margin:0;padding:0 14px}
  .hdanger{background:linear-gradient(180deg,#FF6B5E,#E0322B)!important;box-shadow:0 5px 0 #A61F18!important}
  `;

  function wire() {
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

    // Photos on every avatar.
    const origAv = window.pAv;
    if (typeof origAv === "function") window.pAv = function (id, name) {
      try { const c = window.pCustom && window.pCustom(id); if (c && typeof c.ph === "string" && /^data:image\//.test(c.ph)) return '<span class="pav ph" style="--pg:' + window.pColor(id) + '" aria-hidden="true"><img src="' + E(c.ph) + '" alt=""></span>'; } catch (e) {}
      return origAv.apply(this, arguments);
    };

    // Who's on this phone: its profiles + the "Me" guest. Party games also list your friends and group mates.
    window.playersAll = function () {
      const store = g("store"), meN = (store && store.get("me_name", "")) || "";
      const out = [], seen = new Set(), add = (id, name) => { if (id && !seen.has(id)) { seen.add(id); out.push({ id, name: name || "Player" }); } };
      H.profs.forEach((p) => add(p.id, p.name));
      if (!H.personalOnly && H.circle) H.circle.people.filter((p) => p.visible).forEach((p) => add(p.id, p.name));
      add("me", (meN && meN !== "Me") ? meN : "Guest");
      return out;
    };

    // Renaming a profile goes to the server.
    const origRen = window.pRename;
    if (typeof origRen === "function") window.pRename = function (id, raw) {
      if (!H.holds(id)) return origRen.apply(this, arguments);
      const n = String(raw || "").replace(/[^A-Za-z0-9 _.-]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
      if (n.length < 2) { T("Name needs at least 2 letters"); S("err"); return false; }
      const p = H.profs.find((x) => x.id === id), old = p.name;
      if (n === old) return true;
      p.name = n; saveProfs();
      try { const a = g("acct"); if (whoNow() === id && a) { a.nick = n; g("store").set("acct", a); } } catch (e) {}
      refresh();
      P("update", { pid: id, name: n }).then((r) => { addProf(r.profile); refresh(); T("Name saved"); })
        .catch((e) => { p.name = old; saveProfs(); try { const a = g("acct"); if (whoNow() === id && a) a.nick = old; } catch (e2) {} refresh(); T(e.message || "Couldn't rename"); S("err"); });
      return true;
    };

    // Login screen: only this phone's profiles, plus Find and New.
    const origRL = window.renderLanding;
    if (typeof origRL === "function") window.renderLanding = function () {
      H.personalOnly = true;
      let out; try { out = origRL.apply(this, arguments); } finally { H.personalOnly = false; }
      wireLanding();
      const grid = document.getElementById("lGrid"), add = document.getElementById("lAddBtn"), n = grid ? grid.children.length : 0;
      if (add) add.remove();
      if (grid && !document.getElementById("hNew")) grid.insertAdjacentHTML("beforeend",
        `<button type="button" class="ptile hx" id="hNew" style="--d:${n * 0.04}s"><span class="pav hplus" style="--pg:#2BD67B" aria-hidden="true">+</span><b>New profile</b><small>First time here</small></button>`);
      const sub = document.querySelector("#landing .lsub"); if (sub) sub.textContent = H.profs.length ? "Your profiles on this phone. Tap yours to play." : "New here? Make a profile. Played before? Find yours with your PIN.";
      const note = document.getElementById("lNote"); if (note) note.textContent = "🔒 Profiles are private: only your friends and groups can see them.";
      const me = grid && grid.querySelector('.ptile[data-id="me"] small'); if (me) me.textContent = "This phone only";
      const lp = g("lPick"), play = document.getElementById("lPlay"), edit = document.getElementById("lEdit");
      if (lp && !window.playersAll().some((x) => x.id === lp)) {
        window.lPickSet(null);
        grid.querySelectorAll(".ptile.on").forEach((t) => { t.classList.remove("on"); t.setAttribute("aria-checked", "false"); });
        if (play) { play.disabled = true; play.textContent = "LET'S PLAY"; }
        if (edit) edit.hidden = true;
      }
      if (mode && edit) edit.hidden = true;
      return out;
    };
    // Already signed in when the cards arrived? Show them the first time this screen is opened to switch player.
    const origOL = window.openLanding;
    if (typeof origOL === "function") window.openLanding = function () { const o = origOL.apply(this, arguments); setTimeout(() => { if (started && !mode) howAuto(); }, 350); return o; };
    window.lPickSet = (id) => { try { window.eval("lPick=" + JSON.stringify(id)); } catch (e) {} };

    // Switching player: load that profile's friends and groups.
    const origCP = window.choosePlayer;
    if (typeof origCP === "function") window.choosePlayer = async function (id) {
      if (id !== "me" && !H.holds(id)) { if (typeof window.openLanding === "function") window.openLanding(); return; }
      hp(null);
      H.circle = null; H.lbReset && H.lbReset();
      const r = await origCP.apply(this, arguments);
      if (H.holds(id)) loadCircle(id); else refresh();
      return r;
    };

    // Other people's cards come from the server (friends and group mates only).
    const origPf = window.pfOpen;
    if (typeof origPf === "function") window.pfOpen = function (id, sc) {
      if (id === "me" || H.holds(id) || id === whoNow()) return origPf.apply(this, arguments);
      const c = H.circle && H.circle.people.find((x) => x.id === id);
      if (c && c.visible) { openView(id); return; }
      T("🔒 This profile is private");
    };

    // Me page.
    const origAcct = window.renderAcct;
    if (typeof origAcct === "function") window.renderAcct = function () { const o = origAcct.apply(this, arguments); meRender(); return o; };
    wireMe();

    // Old shared player list from before v97: hide it (everyone now finds their own profile).
    if (!ls.get("clueless_v97")) {
      try { const store = g("store"); store && store.set("players", []); } catch (e) {}
      ls.set("clueless_v97", "1");
    }

    (async () => {
      await loadMine();
      writePc();
      const w = whoNow();
      if (w !== "me" && !H.holds(w)) {
        // This phone played as someone before PINs existed: help them unlock or claim it.
        if (typeof window.openLanding === "function") window.openLanding();
        let hit = null; try { hit = ((await P("search", { id: w })).results || [])[0]; } catch (e) {}
        if (hit) { findQ = hit.name; hp(hit.claimed ? "pin" : "claim", { sel: { id: hit.id, name: hit.name } }); }
        else { findQ = ""; hp("find"); }
        T("Clueless now has PINs. Unlock your profile to keep playing");
      } else if (H.holds(w)) await loadCircle(w);
      refresh();
      started = true; howAuto();
      if (H.pendingJoin) setTimeout(joinPrompt, 800);
    })();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
})();
