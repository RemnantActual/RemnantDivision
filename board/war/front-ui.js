// The War tab: draws the front-lines war and, for the admin, makes moves.
// The page replays data/front-moves.json with war/front.js (loaded first), so the clock is live and
// the map is always what the rules say. Admin moves are posted as comments on the "War moves" issue
// with the admin's own GitHub key (kept only in this browser); scripts/tick.js then saves them for everyone.
// Until a move shows up in the saved file, this browser shows it as pending.
// Players send troops in Discord through CCN's /war and its buttons. /war also hands Cognizants a link to
// this page signed in (#war/signin/...): then they send and buy right here. Each request goes to CCN as a
// message through a Discord webhook (its mailbox), and CCN edits the message to answer, running the same
// checks as the buttons. The pass and the webhook come from CCN; this page only keeps them in this browser.
// Or anyone with Discord logs in here with the Personnel section's Discord login (personnel/, shared: one
// sign-in for both). Those requests go sealed through Core Systems' personnel mailbox (personnel/mailbox.js),
// and a Council member signed in that way is an admin too: their moves are posted by Core Systems as the key would.
// Admin passwords: an admin signed in with the key can lock that key with a password ("lock" lines on the
// War moves issue, saved to data/front-locks.json). Typing the password unlocks the key in the browser.
// Anyone with a password can do whatever the key can, and a removed password still opens old copies:
// to cut someone off for good, make a new key and add the passwords again.
(function () {
  "use strict";
  const W = window.FrontWar;
  const REPO = "RemnantActual/RemnantDivision", ADMIN = "RemnantActual", MOVES_TITLE = "War moves";
  const DISCORD_URL = "https://discord.gg/By6V7quSFK"; // where players send troops (CCN's /war)
  const KEY = "fw-key", PENDING = "fw-pending", WHO = "fw-who", PLAN = "fw-plan";
  const ITER = 600000; // PBKDF2 rounds: slows down guessing a password from its public locked copy
  const N = W.GRAPH.nodes, ADJ = W.GRAPH.adj, HQ = W.GRAPH.hq, P = W.P;
  const OURS = "#4ef08a", RED = "#ff6b6b", EDIT = "#ffd27a", GREY = "#8e9b96";
  const PALETTE_NAMES = ["Amber", "Red", "Violet", "Cyan", "Magenta", "Yellow", "Orange", "Steel"];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const f1 = (n) => Math.round(n * 10) / 10;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } } };

  // ---- data ----
  let file = null, snap = null, locks = [], box = null, timer = 0, playing = 0;
  // moves posted since the Action last saved front-moves.json, read straight from the War moves issue
  let fresh = [], freshAt = 0, freshWait = 0, freshFor = null;
  // sends made from this page, played on the map straight away until their real move comes back (CCN posts
  // them a few seconds later): { node, n, by, at }. ui.onWay is the ones still waiting, for the map's marks.
  let sent = [];
  const SENT_MS = 5 * 60000;
  // ui.admin reads as "acting as admin": an admin who also signed in from /war can switch to playing (ui.play),
  // which hides everything admin and shows the map as players see it, with the player's send and buy.
  const PLAY = "fw-play";
  const ui = { plan: (() => { try { return JSON.parse(store.get(PLAN) || "[]"); } catch { return []; } })(), useKey: false, pw: false, pick: null, amt: 25, edit: false, msg: "", msgOk: false, admin: false, login: null, signing: false, busy: false, level: "Normal", help: false, multi: false, group: [], rewind: null, front: null, more: {}, fine: {}, player: null, playerErr: "", buy: {} };
  Object.defineProperty(ui, "admin", { get() { return (this.isAdmin || this.council) && !(this.play && me()); }, set(v) { this.isAdmin = v; } });
  ui.isAdmin = false;
  ui.play = store.get(PLAY) === "1";
  const pending = () => { try { return JSON.parse(store.get(PENDING) || "[]"); } catch { return []; } };
  const setPending = (list) => store.set(PENDING, list.length ? JSON.stringify(list) : null);
  const same = (a, b) => a[0] === b[0] && JSON.stringify(a[2] ?? {}) === JSON.stringify(b[2] ?? {});
  // the saved moves up to the Action's 15-minute margin, then the comments from there on (none is in both)
  const OVERLAP = 15 * 60000;
  const cutOf = () => Date.parse(file?.at) - OVERLAP;
  // Two lists of moves from the issue put together: each move as often as the list with more of it has it (a
  // comment can hold the same move twice). GitHub can list a new comment late, so a fresh read never takes away
  // a move the page already has.
  function mergeMoves(a, b) {
    const key = (m) => `${Date.parse(m[1])}|${m[0]}|${JSON.stringify(m[2] ?? {})}`, have = new Map();
    for (const m of a) have.set(key(m), (have.get(key(m)) ?? 0) + 1);
    const out = [...a], seen = new Map();
    for (const m of b) { const k = key(m), c = (seen.get(k) ?? 0) + 1; seen.set(k, c); if (c > (have.get(k) ?? 0)) out.push(m); }
    return out.sort((x, y) => Date.parse(x[1]) - Date.parse(y[1]));
  }
  function movesFrom(comments) {
    return comments.filter((c) => c.user?.login === ADMIN && Date.parse(c.created_at) > cutOf()).flatMap((c) => (c.body ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("[")).map((l) => {
      try { const [type, data] = JSON.parse(l); return typeof type === "string" && type !== "lock" && type !== "unlock" ? [type, c.created_at, data ?? {}] : null; } catch { return null; }
    }).filter(Boolean));
  }
  // GitHub lets a visitor without a key read 60 times an hour, so without one this asks every 2 minutes at most
  async function loadFresh() {
    if (!file?.issue || !Number.isFinite(cutOf())) { fresh = []; return; }
    const now = Date.now();
    // a newer save: keep the moves still after its cut (the rest are in it now), and check GitHub for any missed
    if (freshFor !== file.at) { fresh = fresh.filter((m) => Date.parse(m[1]) > cutOf()); freshAt = 0; freshFor = file.at; }
    if (now < freshWait || now - freshAt < (key() ? 20000 : 120000)) return;
    freshAt = now;
    try {
      const got = [];
      for (let page = 1; page <= 10; page++) {
        const res = await fetch(`https://api.github.com/repos/${REPO}/issues/${file.issue}/comments?since=${new Date(cutOf()).toISOString()}&per_page=100&page=${page}`, { cache: "no-cache", headers: { Accept: "application/vnd.github+json", ...(key() ? { Authorization: `Bearer ${key()}` } : {}) } });
        if (!res.ok) { if (res.status === 403 || res.status === 429) freshWait = now + 10 * 60000; return; }
        const batch = await res.json();
        got.push(...batch);
        if (batch.length < 100) break;
      }
      fresh = mergeMoves(fresh.filter((m) => Date.parse(m[1]) > cutOf()), movesFrom(got));
    } catch { /* offline: keep what we have */ }
  }

  function allMoves() {
    const cut = cutOf();
    const saved = Number.isFinite(cut) && fresh.length ? [...(file?.moves ?? []).filter((m) => Date.parse(m[1]) <= cut), ...fresh.filter((m) => Date.parse(m[1]) > cut)] : file?.moves ?? [];
    // a pending move is done once the saved file has it: same move, same comment time (GitHub's, kept when it
    // was sent). Each saved move ticks off one pending move, so two identical moves both count until both are saved.
    const used = new Set();
    const left = pending().filter((p) => {
      if (Date.now() - Date.parse(p[1]) >= 30 * 60000) return false;
      const k = saved.findIndex((m, i) => !used.has(i) && same(m, p) && Date.parse(m[1]) === Date.parse(p[1]));
      if (k < 0) return true;
      used.add(k); return false;
    });
    setPending(left);
    sent = sent.filter((x) => Date.now() - Date.parse(x.at) < SENT_MS);
    const mine = sent.filter((x) => {
      const k = saved.findIndex((m, i) => !used.has(i) && m[0] === "send" && m[2]?.by === x.by && m[2]?.node === x.node && m[2]?.n === x.n && Date.parse(m[1]) >= Date.parse(x.at) - 10000);
      if (k < 0) return true;
      used.add(k); return false;
    });
    sent = mine;
    ui.onWay = mine;
    return { moves: [...saved, ...left, ...mine.map((x) => ["send", x.at, { node: x.node, n: x.n, by: x.by }])], waiting: left.length };
  }
  // live: carry on from the saved snapshot; rewound: replay the war up to the picked time
  function state() {
    const { moves, waiting } = allMoves();
    return { s: ui.rewind != null ? W.replay(moves, ui.rewind) : W.resume(snap, moves, Date.now()), waiting };
  }

  async function load() {
    try {
      const res = await fetch("data/front-moves.json", { cache: "no-cache" });
      if (res.ok) file = await res.json();
      else if (res.status === 404) file = file ?? { moves: [], issue: null };
    } catch { /* offline: keep what we have */ }
    try { const res = await fetch("data/front-locks.json", { cache: "no-cache" }); if (res.ok) locks = (await res.json()).locks ?? []; } catch { /* keep */ }
    try { const res = await fetch("data/front-snap.json", { cache: "no-cache" }); if (res.ok) snap = await res.json(); } catch { /* replay from the start instead */ }
    await loadFresh();
  }

  // ---- admin passwords ----
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  async function aesKey(pw, salt, iter) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function lockKey(pw, secret) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(pw, salt, ITER), new TextEncoder().encode(secret));
    return { salt: b64(salt), iv: b64(iv), ct: b64(ct), iter: ITER };
  }
  async function unlockKey(pw) {
    for (const l of locks) {
      try { const k = await aesKey(pw, unb64(l.salt), l.iter); return { name: l.name, key: new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(l.iv) }, k, unb64(l.ct))) }; }
      catch { /* not this one */ }
    }
    return null;
  }

  // ---- GitHub, admin only ----
  const key = () => store.get(KEY);
  async function gh(path, opts = {}) {
    const res = await fetch(`https://api.github.com${path}`, { ...opts, headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${key()}`, ...(opts.body ? { "Content-Type": "application/json" } : {}) } });
    if (!res.ok) throw new Error(res.status === 401 ? "GitHub didn't accept the key." : res.status === 403 || res.status === 404 ? "The key can't write issues on the board's repo." : `GitHub answered ${res.status}.`);
    return res.status === 204 ? null : res.json();
  }
  async function checkKey() {
    if (!key()) { ui.admin = false; ui.login = null; return; }
    try { const me = await gh("/user"); ui.login = me.login; ui.admin = me.login === ADMIN; if (!ui.admin) ui.msg = `Signed in as ${me.login}, which isn't an admin. Only ${ADMIN}'s moves count.`; }
    catch (e) { ui.admin = false; ui.msg = e.message; }
  }
  async function movesIssue() {
    file = file ?? { moves: [], issue: null };
    if (file.issue) return file.issue;
    const open = await gh(`/repos/${REPO}/issues?state=open&creator=${ADMIN}&per_page=100`);
    const found = open.find((i) => i.title.trim() === MOVES_TITLE);
    if (found) return (file.issue = found.number);
    const made = await gh(`/repos/${REPO}/issues`, { method: "POST", body: JSON.stringify({ title: MOVES_TITLE, body: "The war's moves, one per comment, posted from the War tab. Don't edit or delete these: the war is replayed from them." }) });
    return (file.issue = made.number);
  }
  // check a move against the rules here first, then post it
  async function move(type, data = {}, sure) {
    if (!ui.admin || ui.busy) return;
    const { s } = state(), test = structuredClone(s);
    if (type !== "start") {
      if (!test) return say("Start a war first.");
      const why = W.apply(test, [type, new Date().toISOString(), data]);
      if (why) return say(why);
    }
    if (sure && !confirm(sure)) return;
    const c = await post([type, data]);
    if (c) { setPending([...pending(), [type, c.created_at, data]]); say("Sent. Everyone sees it in a few minutes, once GitHub has saved it.", true); }
  }
  // several readied moves go up as one comment, one move per line, so they land together
  async function push() {
    if (!ui.admin || ui.busy || !ui.plan.length) return;
    const { s } = state(); if (!s) return say("Start a war first.");
    const test = structuredClone(s), at = new Date().toISOString(), lines = ui.plan.map((p) => [p.type, p.type === "place" ? { node: p.node, front: p.front, n: p.n } : { node: p.node, n: p.n }]);
    for (const [type, data] of lines) { const why = W.apply(test, [type, at, data]); if (why) return say(`${data.node}: ${why} Fix or remove it, then push again.`); }
    const c = await post(lines);
    if (c) { setPending([...pending(), ...lines.map(([type, data]) => [type, c.created_at, data])]); setPlan([]); say(`Pushed ${lines.length} move${lines.length > 1 ? "s" : ""} together. Everyone sees them in a few minutes.`, true); }
  }
  function setPlan(list) { ui.plan = list; store.set(PLAN, list.length ? JSON.stringify(list) : null); render(); }
  // add to the readied moves; readying the same node, front and kind again adds to it
  const sameEntry = (p, e) => p.node === e.node && p.type === e.type && p.front === e.front;
  function ready(entry) {
    const had = ui.plan.find((p) => sameEntry(p, entry));
    if (had) { setPlan(ui.plan.map((p) => (p === had ? { ...p, n: entry.n } : p))); return say(`${entry.node}: ${entry.type === "place" ? "+" : "−"}${entry.n} readied now.`, true); }
    setPlan([...ui.plan, entry]);
  }
  async function post(line, done) {
    ui.busy = true; say("Sending…", true);
    let c = null;
    try {
      if (!key() && ui.council) { const a = await councilPost(Array.isArray(line[0]) ? line : [line]); c = { created_at: a.at ?? new Date().toISOString() }; if (done) say(done, true); ui.busy = false; render(); return c; }
      const n = await movesIssue(); c = await gh(`/repos/${REPO}/issues/${n}/comments`, { method: "POST", body: JSON.stringify({ body: (Array.isArray(line[0]) ? line : [line]).map((l) => JSON.stringify(l)).join("\n") }) }); if (done) say(done, true); }
    catch (e) { say(e.message); }
    ui.busy = false; render();
    return c;
  }
  function say(text, ok = false) { ui.msg = text; ui.msgOk = ok; render(); }

  // ---- players signed in from Discord ----
  // { hook, pass, name, exp }: hook is CCN's mailbox webhook ("id/token"), pass is what CCN signed. Only CCN
  // can check the pass; the page reads its name and end time to show them, and a bad one is refused by CCN.
  const ME = "fw-me";
  const urlText = (x) => new TextDecoder().decode(Uint8Array.from(atob(String(x).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  const DSESS = "pw-session"; // the Personnel login's session (personnel/app.js), shared with this page
  const dsess = () => { try { const d = JSON.parse(store.get(DSESS) || "null"); return d && d.exp > Date.now() && d.pass ? d : null; } catch { return null; } };
  const me = () => {
    const d = dsess();
    if (d) return { discord: true, pass: d.pass, name: d.me?.name ?? "", exp: d.exp, id: d.me?.id ?? null };
    try { const m = JSON.parse(store.get(ME) || "null"); return m && m.exp > Date.now() ? m : null; } catch { return null; }
  };
  // Personnel's sealed mailbox, loaded the first time it's needed (both War pages sit in board/, next to personnel/)
  let pmb = null, pcfg = null;
  const PBASE = () => new URL("../personnel/", location.href).href;
  async function personnelMailbox(fresh = false) {
    if (pmb && !fresh) return pmb;
    const [{ mailbox }, { default: cfg }] = await Promise.all([import(PBASE() + "mailbox.js"), import(PBASE() + "config.js")]);
    pcfg = { ...cfg };
    try { const h = await (await fetch(`${PBASE()}hook.json?t=${Date.now()}`, { cache: "no-store" })).json(); if (/^\d{15,25}\/[\w-]{20,}$/.test(h?.webhook ?? "")) pcfg.webhook = h.webhook; } catch { /* config.js's address */ }
    return (pmb = mailbox(pcfg));
  }
  async function viaPersonnel(op, extra) {
    const d = dsess();
    if (!d) throw new Error("Your sign-in has run out. Log in with Discord again.");
    const req = { op: `war.${op}`, pass: d.pass, ...extra };
    try {
      let mb = await personnelMailbox();
      try { return await mb.ask(req); } catch (e) { if (e.status !== 503) throw e; mb = await personnelMailbox(true); return await mb.ask(req); }
    } catch (e) {
      if (e.status === 401) { store.set(DSESS, null); ui.player = null; ui.council = false; }
      throw e;
    }
  }
  // the Council's moves, through Core Systems: one request, or parts that it posts together
  async function councilPost(lines) {
    const d = dsess(), mb = await personnelMailbox();
    if (await mb.fits({ op: "war.admin", pass: d.pass, lines })) return viaPersonnel("admin", { lines });
    const groups = [];
    let cur = [];
    for (const l of lines) {
      if (cur.length && !(await mb.fits({ op: "war.admin", pass: d.pass, lines: [...cur, l], batch: "b".repeat(16), part: 19, parts: 20 }))) { groups.push(cur); cur = []; }
      cur.push(l);
    }
    if (cur.length) groups.push(cur);
    if (groups.length > 20) throw new Error("That's too many moves to send at once. Push them in a few goes.");
    const batch = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    let last = null;
    for (let i = 0; i < groups.length; i++) last = await viaPersonnel("admin", { lines: groups[i], batch, part: i, parts: groups.length });
    return last;
  }
  // Off to the Personnel page to log in with Discord; it sends you back here afterwards.
  function discordLogin() {
    try { sessionStorage.setItem("pw-return", location.pathname + location.search + (location.hash || "#war")); } catch { /* blocked */ }
    location.href = PBASE() + "#login";
  }
  function signIn(code) {
    try {
      const { hook, pass } = JSON.parse(urlText(code));
      const body = JSON.parse(urlText(String(pass).split(".")[0]));
      if (!/^\d{15,25}\/[\w-]{20,}$/.test(hook) || !(body.e > Date.now())) return false;
      store.set(ME, JSON.stringify({ hook, pass, name: String(body.n ?? "").slice(0, 32), exp: body.e }));
      ui.player = null; ui.playerErr = "";
      return true;
    } catch { return false; }
  }
  const signedOut = () => { store.set(ME, null); ui.player = null; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Posts { v: 1, op, pass, ... } to CCN's mailbox webhook, then reads the message back until CCN has answered in it.
  async function ccn(op, extra = {}) {
    if (dsess()) return viaPersonnel(op, extra);
    const m = me();
    if (!m) throw new Error("Your sign-in has run out. In the Discord, type /war and press Open the map signed in.");
    const base = `https://discord.com/api/webhooks/${m.hook}`;
    let res;
    try {
      res = await fetch(`${base}?wait=true`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: JSON.stringify({ v: 1, op, pass: m.pass, ...extra }), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(15000) });
    } catch { throw new Error("Can't reach Discord right now. Try again, or send from /war in the Discord."); }
    if (res.status === 401 || res.status === 404) { signedOut(); throw new Error("This sign-in no longer works. In the Discord, type /war and press Open the map signed in."); }
    if (!res.ok) throw new Error(res.status === 429 ? "Too many tries. Wait a moment." : `Discord answered ${res.status}.`);
    const { id } = await res.json();
    for (let k = 0; k < 20; k++) {
      await sleep(k < 5 ? 600 : 1200);
      const r = await fetch(`${base}/messages/${id}`, { cache: "no-store" }).catch(() => null);
      if (r?.status === 404) break;
      if (!r?.ok) continue;
      let a = null;
      try { a = JSON.parse((await r.json()).content); } catch { continue; }
      if (a?.re !== 1) continue;
      if (a.status === 401) signedOut();
      if (a.error) throw new Error(a.error);
      return a;
    }
    throw new Error("CCN didn't answer, so the bot may be offline. Send from /war in the Discord instead.");
  }
  let meAt = 0;
  // the newest move time the page has: CCN answers with what's been posted since, so a signed-in page
  // keeps up through CCN instead of GitHub (which allows a visitor 60 reads an hour)
  const newest = () => Math.max(cutOf(), ...(freshFor === file?.at ? fresh : []).map((m) => Date.parse(m[1])));
  async function refreshMe(force = false) {
    if (!me()) { ui.player = null; return; }
    if (!force && Date.now() - meAt < 60000) return;
    meAt = Date.now();
    const after = file?.issue && Number.isFinite(cutOf()) ? newest() : null;
    try {
      const a = await ccn("me", after == null ? {} : { after });
      ui.player = a; ui.playerErr = "";
      ui.council = Boolean(me()?.discord && a.admin);
      if (Array.isArray(a.moves) && after != null && after === newest()) {
        if (freshFor !== file.at) { fresh = fresh.filter((m) => Date.parse(m[1]) > cutOf()); freshFor = file.at; }
        fresh = mergeMoves(fresh, a.moves.filter((m) => Array.isArray(m) && Date.parse(m[1]) > after));
        freshAt = Date.now();
      } else if (a.more) { freshAt = 0; await loadFresh(); }
    } catch (e) { ui.player = null; ui.playerErr = e.message; }
  }
  const myId = () => { if (me()?.discord) return me().id; try { return String(JSON.parse(urlText(String(me()?.pass).split(".")[0])).u); } catch { return null; } };
  async function playerAct(op, body) {
    if (ui.busy) return;
    ui.busy = true; say("Sending…", true);
    let ok = false;
    try { const r = await ccn(op, body); ok = r.ok; ui.busy = false; say(r.text, r.ok); } catch (e) { ui.busy = false; say(e.message); }
    if (ok && op === "send") {
      sent.push({ node: body.node, n: body.n, by: myId(), at: new Date().toISOString() });
      render();
      // CCN posts it a few seconds later; pick up the real move then (and a little later, in case GitHub was slow)
      for (const ms of [7000, 20000, 45000]) setTimeout(async () => { if (ui.onWay?.length) { await refreshMe(true); render(); } }, ms);
      return;
    }
    await refreshMe(true); render();
  }
  const signedIn = () => Boolean(me() && ui.player?.allowed && !ui.player.closed);
  function playerPanel(pool) {
    const m = me();
    if (!m) return `<section class="hud pad fw-me" style="--hl:${OURS}"><div class="row sb"><div><p class="k slash">Play</p><p class="k">Anyone with Discord can send troops. Log in once; it works on Personnel too.</p></div><button class="btn solid" style="--c:${OURS}" data-act="dlogin"><span>Log in with Discord</span></button></div></section>`;
    const p = ui.player, until = new Date(m.exp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const line = !p ? (ui.playerErr || "Checking with Core Systems…")
      : !p.allowed ? "You can look, but not send right now."
      : p.closed ? p.closed
      : `Free pool ${pool}${p.wait ? ` · you can send again in ${p.wait}s` : ""}. Pick a node to send troops there.`;
    const buys = signedIn() ? (p.tokens || []).filter((t) => t.have > 0).map((t) => {
      const max = Math.min(t.have, 100), n = Math.min(max, ui.buy[t.key] || 1);
      return `<div class="row fw-amt" style="--c:${OURS}"><span class="k">${esc(t.label)} · ${t.troops} troops each · you have ${t.have}</span><input class="num" type="number" min="1" max="${max}" value="${n}" id="fw-buy-${esc(t.key)}" data-act="buyamt" data-k="${esc(t.key)}" aria-label="${esc(t.label)} tokens to spend"><button class="btn" style="--c:${OURS};border-color:${OURS};color:${OURS}" data-act="pbuy" data-k="${esc(t.key)}"><span>Buy</span></button></div>`;
    }).join("") : "";
    return `<section class="hud pad fw-me" style="--hl:${OURS}"><div class="row sb"><div><p class="k slash">Signed in from Discord${ui.council ? " · Council: admin" : ""}</p><h3 class="h">${esc(m.name || "Member")}</h3></div><button class="btn" data-act="psignout"><span>Sign out</span></button></div>
      <p class="k">${esc(line)} Signed in until ${esc(until)}.</p>${buys ? `<p class="k slash">Buy troops with tokens</p>${buys}` : ""}</section>`;
  }

  // a front's side: enemy (attacks players), friend (an ally players can reinforce) or neutral (fights nobody)
  const SIDE = { enemy: { front: "Enemy front", tag: "", rim: "", btn: "Enemy" }, friend: { front: "Allied front", tag: " · Ally", rim: "ALLY · ", btn: "Ally" }, neutral: { front: "Neutral front", tag: " · Neutral", rim: "NEUTRAL · ", btn: "Neutral" } };
  const sideOf = (f) => SIDE[f?.side] ? f.side : "enemy";

  // ---- sleep mode ----
  // A screen to leave on: the map fills the screen, zoomed in on the selected node (else the major order's,
  // else Core Systems), with rings, orbits and pulses looping around it, the node's numbers
  // and a clock. It keeps the screen on where the browser allows it. A tap or any key wakes it. The map
  // under the animation is redrawn as the war changes; the animation itself is never restarted.
  let doze = null; // { el, node, lock }
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  async function dozeLock() {
    try { if (doze && document.visibilityState === "visible" && "wakeLock" in navigator) doze.lock = await navigator.wakeLock.request("screen"); } catch { /* not allowed here: the screen may sleep */ }
  }
  const dozeVisible = () => { if (doze) dozeLock(); };
  function dozeStart() {
    if (doze) return;
    const { s } = state();
    const node = ui.pick ?? s?.orders.find((o) => o.state === "open")?.node ?? HQ;
    const el = document.createElement("div");
    el.className = "fw-sleep";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", `Sleep mode on ${N[node].name}. Tap or press any key to wake.`);
    el.tabIndex = -1;
    const clock = () => { const c = el.querySelector(".fw-sleep-clock"); if (c) c.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
    doze = { el, node, lock: null, tick: setInterval(clock, 10000) };
    const x = N[node].x, y = N[node].y, R = node === HQ ? 170 : 110, half = node === HQ ? 290 : 220;
    el.innerHTML = `<svg viewBox="${f1(x - half)} ${f1(y - half)} ${half * 2} ${half * 2}" aria-hidden="true" class="fw-sl-base"><g class="fw-sleep-map"></g></svg><svg viewBox="${f1(x - half)} ${f1(y - half)} ${half * 2} ${half * 2}" aria-hidden="true"><g class="fw-sleep-map fw-sl-live"></g></svg>${still() ? "" : dozeLoop(R, half)}
      <p class="fw-sleep-hint">Tap to wake</p><div class="fw-sleep-info"></div><p class="fw-sleep-clock"></p>`;
    const wake = (e) => { e.preventDefault(); dozeStop(); };
    el.addEventListener("click", wake);
    el.addEventListener("keydown", wake);
    document.body.append(el);
    document.documentElement.classList.add("fw-dozing");
    document.addEventListener("visibilitychange", dozeVisible);
    dozeLock();
    render();
    el.focus();
  }
  function dozeStop() {
    if (!doze) return;
    const { el, lock, node, tick } = doze;
    clearInterval(tick);
    doze = null;
    lock?.release().catch(() => {});
    document.removeEventListener("visibilitychange", dozeVisible);
    document.documentElement.classList.remove("fw-dozing");
    el.remove();
    render();
    box?.querySelector(`[data-node="${node}"]`)?.focus({ preventScroll: true });
  }
  // The loop sits over the map, not in it: each moving part is its own small SVG that the browser spins or
  // scales on the GPU (CSS transforms), so they cost the map nothing while it keeps its own live animations.
  // Phases come from the clock, so waking and sleeping again doesn't make it jump.
  function dozeLoop(R, half) {
    const size = f1((R * 2.6 * 100) / (half * 2)), vb = `${f1(-R * 1.3)} ${f1(-R * 1.3)} ${f1(R * 2.6)} ${f1(R * 2.6)}`;
    const ph = (dur) => `animation-duration:${dur}s;animation-delay:-${f1((Date.now() / 1000) % dur)}s`;
    const layer = (cls, dur, body) => `<svg class="${cls}" viewBox="${vb}" style="${dur ? ph(dur) : ""}">${body}</svg>`;
    const pt = (deg, r) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
    const ticks = Array.from({ length: 24 }, (_, k) => { const [x1, y1] = pt(k * 15, R * 1.02), [x2, y2] = pt(k * 15, R * (k % 6 ? 1.07 : 1.13)); return `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`; }).join("");
    const pulse = (k) => `<svg class="fw-sl-pulse" viewBox="${vb}" style="animation-delay:-${f1(((Date.now() / 1000) + k * 2.2) % 4.4)}s"><circle r="${f1(R * 1.25)}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
    return `<div class="fw-sleep-loop" style="width:${size}vmin;height:${size}vmin" aria-hidden="true">
      <div class="fw-sl-glow"></div>
      ${layer("", 0, `<g fill="none" stroke="currentColor"><circle r="${R}" stroke-opacity=".5" stroke-width="1.5"/><path d="M${-R * 1.2} 0H${-R * 0.3}M${R * 0.3} 0H${R * 1.2}M0 ${-R * 1.2}V${-R * 0.3}M0 ${R * 0.3}V${R * 1.2}" stroke-opacity=".25"/></g>`)}
      ${layer("fw-sl-ccw", 48, `<g stroke="currentColor" stroke-opacity=".7" stroke-width="1.5">${ticks}</g>`)}
      ${layer("fw-sl-cw", 26, `<circle r="${f1(R * 0.72)}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="26 14 4 14" stroke-opacity=".85"/>`)}
      ${layer("fw-sl-ccw", 17, `<circle r="${f1(R * 0.46)}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 7"/>`)}
      ${layer("fw-sl-cw", 11, `<circle cx="${f1(R * 0.86)}" r="5" fill="currentColor"/><circle cx="${f1(-R * 0.86)}" r="3" fill="currentColor" fill-opacity=".7"/>`)}
      ${layer("fw-sl-ccw", 19, `<circle cy="${f1(R * 0.59)}" r="3.5" fill="#fff" fill-opacity=".85"/>`)}
      ${pulse(0)}${pulse(1)}
    </div>`;
  }
  // the map under the loop, the node's numbers and the clock, redrawn with the page
  function dozeUpdate(s, v) {
    const { el, node } = doze, i = node;
    // the same layers as the page's map: the still one is only touched when it changes
    const { base, fx, live } = mapParts(s, v), defs = base.slice(base.indexOf("<defs>"), base.lastIndexOf("</defs>") + 7);
    if (doze.base !== base) el.querySelector(".fw-sl-base .fw-sleep-map").innerHTML = doze.base = base;
    el.querySelector(".fw-sl-live").innerHTML = defs + fx + live;
    const foe = s.own[i] === "f", col = foe ? v.colOf(i) : OURS, fall = v.toFall(i);
    el.style.setProperty("--doze", col);
    const lines = [
      v.ally(i) ? `Our ally ${v.fn(s.of[i])}` : v.neut(i) ? `Neutral: ${v.fn(s.of[i])}` : foe ? `Held by ${v.fn(s.of[i])}` : "Ours",
      `${Math.ceil(s.hp[i])} HP${v.ally(i) ? (s.atk[i] ? ` · ${s.atk[i]} attackers` : "") : s.them[i] ? ` · ${s.them[i]} enemy troops` : ""}`,
      fall != null ? `Falls in ${fall}h` : s.war !== "on" ? "No war right now" : v.ally(i) ? (s.atk[i] ? `${v.need(i)} troops to save it` : "Holding") : foe ? `${v.need(i)} troops to take it` : "Holding"
    ];
    el.querySelector(".fw-sleep-info").innerHTML = `<b>${esc(N[i].name)}</b>${lines.map((l) => `<span>${esc(l)}</span>`).join("")}`;
    el.querySelector(".fw-sleep-clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  // ---- drawing ----
  const hexPath = (x, y, r) => `M${Array.from({ length: 6 }, (_, k) => { const a = (Math.PI / 3) * k + Math.PI / 6; return `${f1(x + Math.cos(a) * r)} ${f1(y + Math.sin(a) * r)}`; }).join("L")}Z`;
  // the shield a front wears when players can't attack it: line art in currentColor, like the logo
  const SHIELD = `<symbol id="fw-shield" viewBox="0 0 100 120" fill="none" stroke="currentColor" stroke-linejoin="round"><defs><pattern id="fw-shield-mesh" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(60)"><path d="M0 0H7M0 0V7" stroke="currentColor" stroke-width=".9" stroke-opacity=".5"/></pattern><clipPath id="fw-shield-in"><path d="M50 17L78 25L81 28L81 59L75 77L50 100L25 77L19 59L19 28L22 25Z"/></clipPath></defs><path d="M50 3L88 14L93 19L93 61L85 86L50 117L15 86L7 61L7 19L12 14Z" fill="#020604" fill-opacity=".85" stroke-width="5"/><path d="M50 3L88 14L93 19L93 61L85 86L50 117L15 86L7 61L7 19L12 14Z" stroke-width="1.2" stroke-opacity=".5" transform="translate(50 60) scale(1.09) translate(-50 -60)" stroke-dasharray="3 4"/><rect width="100" height="120" fill="url(#fw-shield-mesh)" stroke="none" clip-path="url(#fw-shield-in)"/><path d="M50 17L78 25L81 28L81 59L75 77L50 100L25 77L19 59L19 28L22 25Z" stroke-width="2.4" stroke-opacity=".9"/><path d="M50 17V100" stroke-width="1.6" stroke-opacity=".6"/><path d="M28 56L50 69L72 56M31 70L50 82L69 70" stroke-width="4"/><path d="M50 29L59 39L50 49L41 39Z" fill="currentColor" stroke-width="1.5"/><path d="M7 33H2M7 45H2M93 33H98M93 45H98" stroke-width="2.5" stroke-opacity=".8"/></symbol>`;
  const shieldIcon = (cls = "fw-shield-ico") => `<svg class="${cls}" viewBox="0 0 100 120" aria-hidden="true"><use href="#fw-shield"/></svg>`;
  const LOGO = `<symbol id="fw-logo" viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-linejoin="round"><defs><pattern id="fw-mesh" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 0H6M0 0V6" stroke="currentColor" stroke-width=".8" stroke-opacity=".55"/></pattern><clipPath id="fw-core"><path d="M100 48L115.3 63L136.8 63.2L137 84.7L152 100L137 115.3L136.8 136.8L115.3 137L100 152L84.7 137L63.2 136.8L63 115.3L48 100L63 84.7L63.2 63.2L84.7 63Z"/></clipPath></defs><circle cx="100" cy="100" r="74" stroke-width="3"/><circle cx="100" cy="100" r="67" stroke-width="1.5" stroke-opacity=".7"/><circle cx="100" cy="100" r="80" stroke-width="1" stroke-opacity=".45" stroke-dasharray="2 5"/><path d="M129.1 29.8L129.1 36.3L125.6 38.1L124.5 34.4ZM170.2 70.9L165.6 75.5L161.9 74.4L163.7 70.9ZM170.2 129.1L163.7 129.1L161.9 125.6L165.6 124.5ZM129.1 170.2L124.5 165.6L125.6 161.9L129.1 163.7ZM70.9 170.2L70.9 163.7L74.4 161.9L75.5 165.6ZM29.8 129.1L34.4 124.5L38.1 125.6L36.3 129.1ZM29.8 70.9L36.3 70.9L38.1 74.4L34.4 75.5ZM70.9 29.8L75.5 34.4L74.4 38.1L70.9 36.3Z" fill="currentColor" fill-opacity=".35" stroke-width="1.2"/><path d="M159.4 40.6L140.7 64.3L133.9 66.1L135.7 59.3ZM159.4 159.4L135.7 140.7L133.9 133.9L140.7 135.7ZM40.6 159.4L59.3 135.7L66.1 133.9L64.3 140.7ZM40.6 40.6L64.3 59.3L66.1 66.1L59.3 64.3Z" fill="currentColor" fill-opacity=".3" stroke-width="1.6"/><path d="M100 2L104.5 44L100 52L95.5 44ZM198 100L156 104.5L148 100L156 95.5ZM100 198L95.5 156L100 148L104.5 156ZM2 100L44 95.5L52 100L44 104.5Z" fill="currentColor" fill-opacity=".45" stroke-width="1.8"/><rect width="200" height="200" fill="url(#fw-mesh)" stroke="none" clip-path="url(#fw-core)"/><path d="M63 63L137 63L137 137L63 137ZM100 47.7L152.3 100L100 152.3L47.7 100Z" stroke-width="2.6"/><path d="M100 48L115.3 63L136.8 63.2L137 84.7L152 100L137 115.3L136.8 136.8L115.3 137L100 152L84.7 137L63.2 136.8L63 115.3L48 100L63 84.7L63.2 63.2L84.7 63Z" stroke-width="1.4" stroke-opacity=".8"/><path d="M100 80L100 48M114.1 85.9L136.8 63.2M120 100L152 100M114.1 114.1L136.8 136.8M100 120L100 152M85.9 114.1L63.2 136.8M80 100L48 100M85.9 85.9L63.2 63.2" stroke-width="1.4" stroke-opacity=".7"/><ellipse cx="100" cy="100" rx="22" ry="8" stroke-width="5" stroke-opacity=".9"/><circle cx="100" cy="100" r="11" fill="currentColor" fill-opacity=".25" stroke-width="2.2"/><circle cx="96.5" cy="96.5" r="3" fill="currentColor" stroke="none" fill-opacity=".8"/></symbol>`;
  const STARS = (() => { let s2 = 3; const r = () => ((s2 = (s2 * 48271) % 2147483647) / 2147483647); return Array.from({ length: 70 }, () => `<circle cx="${f1(r() * 1080 - 40)}" cy="${f1(r() * 1080 - 40)}" r="${f1(0.5 + r() * 1.4)}" fill="#cfe" opacity="${f1(0.15 + r() * 0.5)}"/>`).join(""); })();
  const RIM = 462;
  // ---- the hacked look: a front with "Automaton" in its name is a cyberattack, so it's drawn as an intrusion.
  // Blocky corrupted sectors instead of a soft blob, circuit traces with data running along them, chips for nodes.
  const isHack = (f) => /automaton/i.test(f?.name ?? "");
  // Their emblem: a chip turned into a machine with one scanning eye.
  const CHIP = `<symbol id="fw-chip" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-linejoin="miter"><path d="M32 16V4M44 16V8M56 16V8M68 16V4M32 84V96M44 84V92M56 84V92M68 84V96M16 32H4M16 44H8M16 56H8M16 68H4M84 32H96M84 44H92M84 56H92M84 68H96" stroke-width="4"/><path d="M28 14H72L86 28V66L68 86H32L14 66V28Z" fill="#0b0202" stroke-width="4.5"/><path d="M31 21H69L79 31V38H21V31Z" fill="currentColor" fill-opacity=".3" stroke-width="1.5"/><path d="M20 43H80L74 58H26Z" fill="currentColor" fill-opacity=".22" stroke-width="3"/><path d="M36 66V78M43 66V80M50 66V80M57 66V80M64 66V78" stroke-width="3.5"/><path class="fw-eye" d="M43 46H57L54 55H46Z" fill="#fff" stroke="currentColor" stroke-width="2"/></symbol>`;
  const chipPath = (x, y, r) => { const q = r * 0.45, o = r + 4; return `M${f1(x - r)} ${f1(y - r)}H${f1(x + r)}V${f1(y + r)}H${f1(x - r)}Z${[-q, q].map((d) => `M${f1(x + d)} ${f1(y - r)}V${f1(y - o)}M${f1(x + d)} ${f1(y + r)}V${f1(y + o)}M${f1(x - r)} ${f1(y + d)}H${f1(x - o)}M${f1(x + r)} ${f1(y + d)}H${f1(x + o)}`).join("")}`; };
  // a wire the way a circuit board routes it: straight, one 45-degree run in the middle, straight
  const tracePath = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.min(Math.abs(dx), Math.abs(dy)), flat = Math.abs(dx) > Math.abs(dy), rest = (Math.max(Math.abs(dx), Math.abs(dy)) - d) / 2;
    const sx = Math.sign(dx), sy = Math.sign(dy), x1 = a.x + (flat ? sx * rest : 0), y1 = a.y + (flat ? 0 : sy * rest);
    return `M${f1(a.x)} ${f1(a.y)}L${f1(x1)} ${f1(y1)}L${f1(x1 + sx * d)} ${f1(y1 + sy * d)}L${f1(b.x)} ${f1(b.y)}`;
  };
  // the ground it holds, in square cells: every cell near one of its nodes or wires, with ragged edges
  // that come from the cell's own position, so they stay put from one redraw to the next
  const CELL = 12;
  function hackCells(held, wires) {
    const on = new Set(), key = (c, r) => c * 1000 + r;
    const add = (x, y, rad) => {
      for (let c = Math.floor((x - rad - 8) / CELL); c <= (x + rad + 8) / CELL; c++) for (let r = Math.floor((y - rad - 8) / CELL); r <= (y + rad + 8) / CELL; r++) {
        const rough = ((((c * 73856093) ^ (r * 19349663)) >>> 0) % 100) / 100;
        if (Math.hypot((c + 0.5) * CELL - x, (r + 0.5) * CELL - y) < rad - 5 + rough * 12) on.add(key(c, r));
      }
    };
    for (const i of held) add(N[i].x, N[i].y, 34);
    for (const [a, b] of wires) for (let t = 0.2; t < 0.9; t += 0.2) add(N[a].x + (N[b].x - N[a].x) * t, N[a].y + (N[b].y - N[a].y) * t, 22);
    // close one-cell holes: an empty square looks like a node
    for (const k of [...on]) for (const h of [k + 1, k + 1000]) if (!on.has(h) && [h - 1, h + 1, h - 1000, h + 1000].every((x) => on.has(x))) on.add(h);
    let fill = "", edge = "", bad = ["", "", ""], spill = "";
    for (const k of on) {
      const r = k % 1000, c = (k - r) / 1000, x = c * CELL, y = r * CELL;
      fill += `M${x} ${y}h${CELL}v${CELL}h-${CELL}z`;
      const roll = (((c * 83492791) ^ (r * 2654435)) >>> 0) % 24;
      if (roll < 3) bad[roll] += `M${x} ${y}h${CELL}v${CELL}h-${CELL}z`;
      // loose fragments breaking off the edge
      if (roll > 13) { const [ox, oy] = [[-1, 0], [1, 0], [0, -1], [0, 1]][roll % 4], far = 1 + (roll % 2); if (!on.has(key(c + ox * far, r + oy * far)) && !on.has(key(c + ox, r + oy))) spill += `M${x + ox * far * CELL + 4} ${y + oy * far * CELL + 4}h5v5h-5z`; }
      if (!on.has(key(c, r - 1))) edge += `M${x} ${y}h${CELL}`;
      if (!on.has(key(c, r + 1))) edge += `M${x} ${y + CELL}h${CELL}`;
      if (!on.has(key(c - 1, r))) edge += `M${x} ${y}v${CELL}`;
      if (!on.has(key(c + 1, r))) edge += `M${x + CELL} ${y}v${CELL}`;
    }
    return { fill, edge, bad, spill };
  }
  // ---- the guarded look: a front with "Defense System" in its name is the opposite of an intrusion.
  // Its ground is a shield of interlocking hexagon plates, its nodes are guard posts, its wires clean twin rails.
  const isGuard = (f) => /defen[sc]e system/i.test(f?.name ?? "");
  const guardPath = (x, y, r) => `M${f1(x)} ${f1(y - r * 1.15)}L${f1(x + r)} ${f1(y - r * 0.7)}V${f1(y + r * 0.25)}L${f1(x)} ${f1(y + r * 1.25)}L${f1(x - r)} ${f1(y + r * 0.25)}V${f1(y - r * 0.7)}Z`;
  const PLATE = 13;
  function guardPlates(held, wires) {
    const w = PLATE * Math.sqrt(3), h = PLATE * 1.5, on = new Set(), key = (q, k) => q * 1000 + k, at = (q, k) => [(q + (k % 2) / 2) * w, k * h];
    const add = (x, y, rad) => {
      for (let k = Math.floor((y - rad) / h); k <= (y + rad) / h + 1; k++) for (let q = Math.floor((x - rad) / w) - 1; q <= (x + rad) / w + 1; q++) { const [cx, cy] = at(q, k); if (Math.hypot(cx - x, cy - y) < rad) on.add(key(q, k)); }
    };
    for (const i of held) add(N[i].x, N[i].y, 36);
    for (const [a, b] of wires) for (let t = 0.2; t < 0.9; t += 0.2) add(N[a].x + (N[b].x - N[a].x) * t, N[a].y + (N[b].y - N[a].y) * t, 19);
    let plates = "", edge = "";
    const wave = ["", "", "", ""];
    for (const id of on) {
      const k = id % 1000, q = (id - k) / 1000, [cx, cy] = at(q, k), odd = k % 2;
      const d = hexPath(cx, cy, PLATE - 1.6);
      plates += d; wave[(((q + k) % 4) + 4) % 4] += d;
      // hexPath's corners start lower right and go clockwise, so its sides face these neighbours in turn
      [[q + odd - 0, k + 1], [q + odd - 1, k + 1], [q - 1, k], [q + odd - 1, k - 1], [q + odd, k - 1], [q + 1, k]].forEach(([a, b], n) => {
        if (on.has(key(a, b))) return;
        const p1 = (Math.PI / 3) * n + Math.PI / 6, p2 = p1 + Math.PI / 3;
        edge += `M${f1(cx + Math.cos(p1) * PLATE)} ${f1(cy + Math.sin(p1) * PLATE)}L${f1(cx + Math.cos(p2) * PLATE)} ${f1(cy + Math.sin(p2) * PLATE)}`;
      });
    }
    return { plates, edge, wave };
  }
  // ---- the lab look: a front with "R&D" or "Experimental" in its name is an unstable experiment, all curves.
  // Plasma with contour lines, reactors with a particle in orbit for nodes, waveforms for wires.
  const isLab = (f) => /R&D|experimental/i.test(f?.name ?? "");
  // Their emblem: a technomancer's sigil, an atom drawn as a summoning circle.
  const SIGIL = `<symbol id="fw-sigil" viewBox="0 0 100 100" fill="none" stroke="currentColor"><circle cx="50" cy="50" r="46" fill="#0b020a" stroke-width="3.5"/><circle cx="50" cy="50" r="39" stroke-width="3" stroke-dasharray="2 5"/><path d="M50 13L82 68.5H18Z" stroke-width="2.5"/><g stroke-width="2.5"><ellipse cx="50" cy="50" rx="30" ry="10"/><ellipse cx="50" cy="50" rx="30" ry="10" transform="rotate(60 50 50)"/><ellipse cx="50" cy="50" rx="30" ry="10" transform="rotate(120 50 50)"/></g><circle class="fw-core" cx="50" cy="50" r="7.5" fill="#fff" stroke-width="3"/></symbol>`;
  const ring = (x, y, r) => `M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  // a sine wave from one node to another, flat at both ends
  const wavePath = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, n = Math.ceil(len / 1.5), turns = Math.max(2, Math.round(len / 17));
    return `M${Array.from({ length: n + 1 }, (_, k) => { const t = k / n, off = Math.sin(t * turns * 2 * Math.PI) * 5 * Math.sin(t * Math.PI); return `${f1(a.x + dx * t - (dy / len) * off)} ${f1(a.y + dy * t + (dx / len) * off)}`; }).join("L")}`;
  };
  // the same wave bent round the rim
  const rimWave = (f) => { const n = Math.ceil(f.span * 5), turns = Math.round(f.span / 3.5); return `M${Array.from({ length: n + 1 }, (_, k) => { const t = k / n, [x, y] = P(f.dir - f.span / 2 + f.span * t, RIM + Math.sin(t * turns * 2 * Math.PI) * (3 + 4 * Math.abs(Math.sin(t * 9)))); return `${f1(x)} ${f1(y)}`; }).join("L")}`; };
  const labDots = (f) => `<pattern id="fw-dots-${esc(f.id)}" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="1.1" fill="${f.color}" fill-opacity=".6"/></pattern>`;
  const hackBits = (f) => `<pattern id="fw-bits-${esc(f.id)}" width="66" height="60" patternUnits="userSpaceOnUse"><g fill="${f.color}" fill-opacity=".34" font-size="11" letter-spacing="4">${["010110", "1A0F01", "100101", "0E1011"].map((t, k) => `<text x="2" y="${11 + k * 15}">${t}</text>`).join("")}</g></pattern>`;
  const STATIC = (() => {
    const rings = W.GRAPH.radii.map((r) => `<circle cx="500" cy="500" r="${r}" stroke-dasharray="2 6"/>`).join("");
    const ticks = Array.from({ length: 72 }, (_, k) => { const d = k * 5, big = d % 30 === 0, [x1, y1] = P(d, RIM), [x2, y2] = P(d, RIM + (big ? 14 : 7)); return `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke-opacity="${big ? 0.7 : 0.3}" stroke-width="${big ? 2 : 1}"/>`; }).join("");
    const compass = [["N", 0], ["E", 90], ["S", 180], ["W", 270]].map(([t, d]) => { const [x, y] = P(d, RIM + 26); return `<text x="${f1(x)}" y="${f1(y)}" class="fw-compass">${t}</text>`; }).join("");
    return { rings, ticks, compass };
  })();

  function render() {
    if (!box) return;
    const focus = document.activeElement?.id;
    const { s, waiting } = state();
    const A = ui.admin && ui.rewind == null;
    // readied moves of a front that has left the war can never be pushed, so they go with it
    if (A && s && ui.plan.some((p) => p.type === "place" && !s.fronts.some((f) => f.on && f.id === p.front))) {
      ui.plan = ui.plan.filter((p) => p.type !== "place" || s.fronts.some((f) => f.on && f.id === p.front));
      store.set(PLAN, ui.plan.length ? JSON.stringify(ui.plan) : null);
    }
    // before the first war the map still shows: an empty board, all ours, with no fronts
    const shown = s ?? Object.assign(W.blank(Date.now(), { fronts: [{ id: "none", name: "", on: false }] }), { war: "off", feed: [], fronts: [], never: true });
    const v = view(shown, A);
    if (doze) dozeUpdate(shown, v);
    box.innerHTML = `<div class="fw" style="--acc:${v?.accent ?? OURS}">
      <header class="fw-head"><div><p class="k slash">Galactic war</p><h2 class="fw-title">The War</h2><button class="btn fw-help-btn" data-act="help" aria-expanded="${ui.help}" aria-pressed="${ui.help}"><span>${ui.help ? "Close tutorial" : "How to play"}</span></button> <button class="btn fw-help-btn" data-act="doze" title="A looping view of the selected node, to leave on screen"><span>Sleep mode</span></button></div>
        ${v ? `<div class="row"><p class="k">${esc(v.clock)}</p><p class="k">${A ? "You hold" : "We hold"} <b class="w">${v.hold}</b></p><p class="k" style="--hl:${A ? RED : OURS}">${A ? "Enemy banked" : "Player pool"} <b>${v.pool}</b></p>${waiting ? `<p class="k" style="--hl:${EDIT}"><b>${waiting} move${waiting > 1 ? "s" : ""} sending</b></p>` : ""}</div>` : ""}</header>
      ${ui.help ? helpPanel(A) : ""}
      ${nowBox(v)}
      ${A ? adminPanel(s, v) : ""}
      ${mapSvg(shown, v) + (s && !shown.never ? timeline(s) : "") + (ui.front && shown.fronts.some((f) => f.id === ui.front) ? frontPanel(shown, v, A) : selPanel(shown, v, A)) + playerPanel(shown.troops) + (s ? logPanel(s) : "")}
      ${adminFooter()}
    </div>`;
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    placeCards();
  }

  function view(s, A) {
    const ids = N.map((n, i) => i), FR = s.fronts.filter((f) => f.on), fr = (id) => s.fronts.find((f) => f.id === id);
    const fn = (id) => fr(id)?.name ?? "the enemy", fc = (id) => fr(id)?.color ?? GREY;
    const reg = ids.map((i) => W.regionOf(s.fronts, i));
    const colOf = (i) => fc(s.own[i] === "f" ? s.of[i] : s.tf[i] || reg[i]);
    const open = s.orders.filter((o) => o.state === "open"), orderAt = (i) => open.find((o) => o.node === i);
    const T = open.length ? open[0].node : null;
    const rate = (i) => (s.own[i] === "u" ? s.them[i] * W.DRAIN : 0);
    const toFall = (i) => (rate(i) > 0 ? Math.ceil(s.hp[i] / rate(i)) : null);
    const ally = (i) => W.allied(s, i); // a friendly front's node
    const neut = (i) => s.own[i] === "f" && W.neutral(s, s.of[i]); // a neutral front's node
    const need = (i) => (ally(i) ? s.atk[i] + Math.ceil((100 - s.hp[i]) / W.HIT) : Math.ceil(s.them[i] + s.hp[i] / W.hitOn(s, i)));
    const needTo = (i) => (ally(i) ? need(i) : s.own[i] === "u" ? s.them[i] + Math.ceil((100 - s.hp[i]) / W.hitOn(s, i)) : need(i));
    const ours = (i) => s.own[i] === "u" || ally(i);
    const touching = (i) => s.own[i] === "f" && !ally(i) && ADJ[i].some(ours);
    const border = (i) => s.own[i] === "u" && ADJ[i].some((j) => s.own[j] === "f" && !ally(j));
    const heals = (i) => s.own[i] === "f" && s.them[i] > 0 && !s.atk[i];
    const hurt = ids.filter((i) => s.own[i] === "u" && rate(i) > 0).sort((a, b) => toFall(a) - toFall(b));
    const st = (title, text, color, cls, stat, label, pct) => ({ title, text, color, cls, stat, label, pct });
    const blank = (title, text) => st(title, text, GREY, "", "", "", 0);
    const objText = (o) => `${o.kind === "take" ? "Take" : "Hold"} ${N[o.node].name}${o.state === "done" ? " ✓" : o.state === "failed" ? " ✗" : s.own[o.node] === "f" ? ` (${Math.ceil(s.hp[o.node])} HP)` : rate(o.node) > 0 ? " (under attack)" : ""}`;
    const accent = T != null && s.own[T] === "f" ? fc(s.of[T]) : OURS;
    const orderBox = () => { const done = s.orders.filter((o) => o.state === "done").length, all = s.orders.length; return st(open.length ? `Major order · ${all} objective${all > 1 ? "s" : ""}` : "Major order over", s.orders.map(objText).join(" · "), accent, "", `${done}/${all}`, "objectives done", (done / all) * 100); };
    const now = (() => {
      if (s.war !== "on") return blank("No war right now", A ? "Start one in Enemy command." : "Stand by. The next war shows up here.");
      if (s.paused) return blank("The war is paused", A ? "Resume it in Enemy command." : "Nothing moves until it's back on.");
      if (A && !FR.length) return blank("No fronts in this war", "Open Fronts below and turn at least one on.");
      if (!s.own.includes("f") && !s.them.some((x) => x > 0)) return A ? blank("The board is empty", ui.edit ? "Tap nodes and give them to the fronts, or turn Edit board off and attack from the outer edge." : "Tap a node on the outer edge and move troops onto it, or use Edit board.") : blank("No enemy on the board yet", "Stand by. When the enemy shows up, it will be here.");
      if (!A) {
        const d = hurt[0];
        if (d != null) return st(`Defend ${N[d].name}`, `${fn(s.tf[d])} has ${s.them[d]} troops on it. Every troop you send knocks one of theirs off.`, colOf(d), "alarm", `${Math.ceil(s.hp[d])}`, `HP · falls in ${toFall(d)}h`, s.hp[d]);
        const h = ids.filter((i) => ally(i) && s.atk[i] > 0).sort((x, y) => s.hp[x] - s.hp[y])[0];
        if (h != null) return st(`Help ${fn(s.of[h])} hold ${N[h].name}`, `${fn(s.af[h])} is attacking our ally there with ${s.atk[h]} troops. Every troop you send knocks one of them back; the rest repair it.`, colOf(h), "alarm", `${Math.ceil(s.hp[h])}`, `HP · ${need(h)} troops to save it`, s.hp[h]);
        if (open.length === 1 && open[0].kind === "take" && s.own[T] === "f") return st(`Take ${N[T].name}`, s.them[T] ? `${fn(s.of[T])} holds it with ${s.them[T]} troops. Yours push them off first, then hit for ${f1(W.hitOn(s, T))} HP each.` : `${fn(s.of[T])} holds it, with no troops on it. Every troop you send hits it for ${f1(W.hitOn(s, T))} HP.`, colOf(T), "", `${need(T)}`, "troops to take it", s.hp[T]);
        if (s.orders.length) return orderBox();
        return blank("Waiting for orders", "Hit any enemy node that touches our ground. Check-ins, orders and chat fill the pool.");
      }
      const d = ids.filter((i) => s.own[i] === "f" && !ally(i) && s.hp[i] < 100).sort((x, y) => s.hp[x] - s.hp[y])[0], a = hurt[0];
      if (d != null) return st(`Players are hitting ${N[d].name}`, `${heals(d) ? `${s.them[d]} of your troops on it. Heals ${W.REGEN} HP/h while they stay.` : "None of your troops on it, so it is not healing."}${orderAt(d) ? " It is in their major order." : ""}`, colOf(d), "alarm", `${Math.ceil(s.hp[d])}`, `HP · ${need(d)} troops to take`, s.hp[d]);
      if (a != null) return st(`Your attack on ${N[a].name}`, `${fn(s.tf[a])} has ${s.them[a]} troops on it, −${f1(rate(a))} HP/h. Players can knock them off.`, colOf(a), "", `${Math.ceil(s.hp[a])}`, `HP · falls in ${toFall(a)}h`, s.hp[a]);
      if (s.orders.length) return orderBox();
      return blank("No fighting right now", "Tap a player node on your border, or on the outer edge, and move troops onto it.");
    })();
    const day = Math.floor((s.now - s.started) / 86400000) + 1, t = new Date(s.now);
    return {
      s, A, ids, FR, fn, fc, reg, colOf, open, orderAt, rate, toFall, need, needTo, ally, neut, touching, border, heals, objText, accent, now,
      clock: s.never ? "No war yet" : s.war === "on" ? `Day ${day} · ${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${s.paused ? " · paused" : ""}` : "War over",
      hold: A ? `${s.own.filter((o) => o === "f").length}/${N.length}` : `${s.own.filter((o) => o === "u").length}/${N.length}`,
      pool: A ? FR.reduce((n, f) => n + W.spare(s, f.id), 0) : s.troops
    };
  }

  // the tutorial: built from the engine's own numbers, so it stays right if they change
  function helpPanel(A) {
    const e = W.EARN, step = (n, title, text) => `<li><span class="fw-help-n">${n}</span><div><h3 class="h">${title}</h3><p>${text}</p></div></li>`;
    const player = [
      ["The map", "Core Systems is in the centre. Green nodes are ours. Coloured ones belong to an enemy front, and each front attacks from its own side. The numbers over a node are enemy troops sitting on it."],
      ["How we lose ground", `Enemy troops on one of our nodes drain it by ${W.DRAIN} HP an hour each. At 0 HP the enemy takes it. Our nodes don't heal on their own.`],
      ["Earn troops", `Everyone shares one troop pool. Check-ins add ${e.checkin}, finished orders add ${e.order}, and each chat message adds ${e.chat}. Bought troops go in the pool too.`],
      ["Send troops", "In the Discord, type /war and press Send troops. Pick a node from the list (most urgent first) and the amount it needs is filled in for you. Or press Open the map signed in: then tap a node here, pick how many and press Send. The map updates within a minute or two."],
      ["What a send does", `Each troop first knocks one enemy troop off the node, back to their bank. The rest hit an enemy node for ${W.HIT} HP each, or repair one of ours by ${W.HIT}. Anything not needed goes back in the pool.`],
      ["Where you can send", "To an enemy node that touches our ground, or to one of ours that is under attack or hurt. Nodes must touch: you can't jump over enemy ground."],
      ["Taking a node", `Knock an enemy node to 0 HP and it's ours. Enemy nodes heal ${W.REGEN} HP an hour while their troops sit on them, so hit fast. The "Right now" box tells you what matters most.`],
      ["Allies and neutrals", "A front marked NEUTRAL on the rim fights nobody: hit its nodes like an enemy's to take them. One marked ALLY fights on our side. It holds its own ground and attacks enemy fronts, and enemy nodes next to its ground count as touching ours. When an enemy attacks an ally's node, send troops there: each one knocks an attacker back, and the rest repair it."],
      ["Know your enemy", "Tap a front's name on the map's rim for what we know about it. ▶ Replay under the map plays the war back from the start."],
      ["Major orders", "Orders name nodes to take or hold. Follow them: they show in the Right now box and are marked on the map."]
    ];
    const admin = [
      ["You run the enemy", `Each front has ${W.FRONT_TROOPS} troops on Normal (fewer on Easy, more on Hard). Troops not on the map sit banked.`],
      ["Attack", "Tap a player node on your border, or on the outer edge in your front's direction, choose a front and amount, then Move. Pull takes troops back to the bank."],
      ["Ready, then push", "+ Ready lines up several moves. Select several lets you tap a group of nodes (or grab every node a front can hit) and ready the same amount on each. Push all sends them together, so players see them land at once."],
      ["Front against front", "A front can attack another front's node next to its own: tap it and use Attack. The attackers sit on it and the fight is rolled every hour, with luck on both sides, until the node falls or the attackers are all knocked back. A failed attack still leaves damage and fewer defenders."],
      ["Personality and auto-pilot", "Fronts → More gives each front a personality (fast attackers, tough, heals fast) and an auto-pilot: pick a style like Siege or Blitz and it moves troops by itself every few hours. Fine-tune shows every setting."],
      ["Schedule", "Ready moves, then use ⏱ Schedule to have them land at a set time, with an optional war log line. Scheduled moves are listed under Enemy command until they happen; cancel them there."],
      ["Sides", "Each front in Fronts is Enemy, Ally or Neutral, and you can switch it any time. An ally's troops come off players' nodes, it only attacks enemy fronts, and players can send to help it hold. A neutral front attacks nobody, even on auto-pilot, and anyone can take its nodes. Switch an ally back to Enemy to have it betray them."],
      ["Orders and the board", "Tap any node, Core Systems included, to add it to the major order. Edit board sets owners, HP and troops by hand. Fronts lets you add, rename, recolour, turn off and aim fronts."]
    ];
    return `<section class="hud pad fw-help" aria-label="Tutorial">
      <p class="k slash">How to play</p>
      <ol class="fw-help-list">${player.map(([t, x], k) => step(k + 1, t, x)).join("")}</ol>
      ${A ? `<p class="k slash">For admins</p><ol class="fw-help-list">${admin.map(([t, x], k) => step(k + 1, t, x)).join("")}</ol>` : ""}
      <div class="row"><button class="btn solid" data-act="help"><span>Got it</span></button></div>
    </section>`;
  }

  // the replay slider: drag back through the war an hour at a time, or play it forward
  function timeline(s) {
    const start = s.started, end = Date.now(), hours = Math.max(1, Math.floor((end - start) / 3600000));
    const at = ui.rewind == null ? hours : Math.round((ui.rewind - start) / 3600000);
    const day = (t) => { const d = new Date(t); return `Day ${Math.floor((t - start) / 86400000) + 1} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; };
    return `<section class="hud pad fw-time${ui.rewind != null ? " on" : ""}"><div class="row">
      <button class="btn" data-act="replay" aria-label="${playing ? "Stop" : "Play the war from the start"}"><span>${playing ? "■ Stop" : "▶ Replay"}</span></button>
      <input type="range" min="0" max="${hours}" step="1" value="${at}" data-act="rewind" aria-label="Go back in time">
      <span class="k val">${ui.rewind == null ? "Live" : esc(day(ui.rewind))}</span>
      ${ui.rewind != null ? `<button class="btn solid" data-act="live"><span>Back to live</span></button>` : ""}
    </div>${ui.rewind != null ? `<p class="k">You're looking back in time${ui.admin ? ": Enemy command is hidden until you're back to live" : ""}.</p>` : ""}</section>`;
  }
  const TRAIT_TEXT = { attack: ["Slow attackers", "Fast attackers"], tough: ["Fragile", "Tough"], heal: ["Slow healing", "Fast healing"] };
  const traitBadges = (f) => Object.keys(W.TRAITS).filter((k) => (f[k] ?? 1) !== 1).map((k) => `<span class="fw-badge">${TRAIT_TEXT[k][(f[k] ?? 1) > 1 ? 1 : 0]}${k === "heal" && f.heal === 0 ? ": none" : ` ×${f[k]}`}</span>`).join("");
  // a front's card for everyone: tap its name on the map rim
  function frontPanel(s, v, A) {
    const f = s.fronts.find((x) => x.id === ui.front), held = s.own.filter((o, i) => o === "f" && s.of[i] === f.id).length;
    const field = s.them.reduce((a, n, i) => a + (s.tf[i] === f.id ? n : 0), 0) + s.atk.reduce((a, n, i) => a + (s.af[i] === f.id ? n : 0), 0);
    const hack = isHack(f), guard = !hack && isGuard(f), lab = !hack && !guard && isLab(f);
    return `<section class="hud pad fw-sel fw-front${hack ? " fw-hack" : guard ? " fw-guard" : lab ? " fw-lab" : ""}" style="--hl:${f.color};--c:${f.color}">
      <div class="row sb"><div class="row">${f.shield ? shieldIcon("fw-shield-ico lg") : hack ? `<svg class="fw-chip-ico" viewBox="0 0 100 100" aria-hidden="true">${CHIP}<use href="#fw-chip"/></svg>` : lab ? `<svg class="fw-chip-ico" viewBox="0 0 100 100" aria-hidden="true">${SIGIL}<use href="#fw-sigil"/></svg>` : `<span class="fw-dot big"></span>`}<div><p class="k slash">${SIDE[sideOf(f)].front}</p><h3 class="h" style="color:${f.color}"${hack ? ` data-t="${esc(f.name)}"` : ""}>${esc(f.name)}</h3></div></div><button class="btn" data-act="frontclose"><span>Close</span></button></div>
      ${hack && f.on && sideOf(f) === "enemy" ? `<p class="fw-breach"><span>${held ? "Intrusion in progress" : "Probing for a way in"}</span><b>${held}/${s.own.length} nodes compromised</b></p>` : guard && f.on && sideOf(f) === "friend" ? `<p class="fw-breach"><span>${held ? "Firewall online" : "Firewall on standby"}</span><b>${held}/${s.own.length} nodes guarded</b></p>` : lab && f.on ? `<p class="fw-breach"><span>Experiment in progress</span><b>${held}/${s.own.length} nodes in the lab</b></p>` : ""}
      ${f.bio ? `<p class="fw-bio">${esc(f.bio).replace(/\n/g, "<br>")}</p>` : `<p class="k">${A ? "No story yet. Write one in Fronts → More." : "Intel on this front is still coming in."}</p>`}
      <div class="stats"><div class="stat"><p class="k">Nodes held</p><p class="v">${held}</p></div><div class="stat"><p class="k">Troops in the field</p><p class="v">${field}</p></div>
        <div class="stat"><p class="k">Status</p><p class="v sm">${!f.on ? "Out of the war" : f.side === "friend" ? "On our side" : f.side === "neutral" ? "Neutral" : f.shield ? "Shielded" : "Attackable"}</p></div></div>
      ${traitBadges(f) ? `<div class="row tight">${traitBadges(f)}</div>` : ""}
      ${hack ? frontLog(s, f, "Breach log") : guard ? frontLog(s, f, "Defense log") : lab ? frontLog(s, f, "Lab log") : ""}
    </section>`;
  }
  // the last things a front did, from the war's own log
  function frontLog(s, f, title) {
    const did = (s.feed ?? []).filter((x) => x.text.startsWith(f.name + " ")).slice(0, 4);
    return did.length ? `<div class="fw-hacklog"><p class="k slash">${title}</p>${did.map((x) => `<p${x.kind === "loss" ? ' class="hit"' : ""}><span>${new Date(x.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span> ${esc(x.text.slice(f.name.length + 1))}</p>`).join("")}</div>` : "";
  }

  function nowBox(v) {
    const n = v.now;
    return `<section class="hud pad fw-now ${n.cls}" style="--hl:${n.color}">
      <div class="fw-now-text"><p class="k slash">Right now</p><h3 class="h">${esc(n.title)}</h3><p>${esc(n.text)}</p></div>
      ${n.stat !== "" ? `<div class="fw-now-stat"><div><span style="color:${n.color}">${esc(n.stat)}</span><span class="k">${esc(n.label)}</span></div><div class="seg" style="--c:${n.color}"><i style="width:${n.pct}%"></i></div></div>` : ""}
    </section>`;
  }

  function adminPanel(s, v) {
    if (!s || s.war !== "on") {
      return `<section class="hud pad fw-admin"><p class="k slash">Enemy command <span class="red">· admins only</span></p>
        <div class="row"><span class="k">${s ? "War over. Start a new one:" : "No war yet. Start one:"}</span>${["Easy", "Normal", "Hard"].map((l) => `<button class="btn" data-act="level" data-v="${l}" aria-pressed="${ui.level === l}">${l}</button>`).join("")}<button class="btn solid" data-act="start">Start war</button></div>
        <p class="k">The board starts empty with ${s ? "the same fronts as the last war" : "one front"}; ${W.FRONT_TROOPS} troops a front on Normal.</p>${msgLine()}${pwPanel()}</section>`;
    }
    const { FR, fn } = v;
    return `<section class="hud pad fw-admin"><div class="row sb"><p class="k slash">Enemy command <span class="red">· admins only</span></p><p class="k">${FR.map((f) => `${esc(f.name)} ${W.spare(s, f.id)}/${s.total[f.id]}`).join(" · ")}</p></div>
      <div class="row"><span class="k">Major order</span><span class="fw-orders">${s.orders.length ? esc(s.orders.map(v.objText).join(" · ")) : "None yet. Tap any node and add it."}</span>${s.orders.length ? `<button class="btn" data-act="clearorders">Clear</button>` : ""}</div>
      ${planPanel(s, v)}
      <div class="row"><button class="btn" data-act="${s.paused ? "resume" : "pause"}" aria-pressed="${s.paused}">${s.paused ? "Resume" : "Pause"}</button><button class="btn" style="--c:${EDIT}" data-act="edit" aria-pressed="${ui.edit}">${ui.edit ? "Edit board: on" : "Edit board"}</button><button class="btn" style="--c:${RED};color:#ff8a8a" data-act="end">End war</button></div>
      ${ui.edit ? `<div class="fw-edit"><p class="k" style="color:${EDIT}">Edit board on: tap any node to set its owner, health and troops. Rules off, nothing in the log.</p>
        <div class="row"><span class="k">Player pool</span><button class="btn" data-act="pool" data-n="-10">−10</button><button class="btn" data-act="pool" data-n="10">+10</button>${FR.map((f) => `<span class="k">${esc(f.name)} bank</span><button class="btn" data-act="bank" data-f="${esc(f.id)}" data-n="-10">−10</button><button class="btn" data-act="bank" data-f="${esc(f.id)}" data-n="10">+10</button>`).join("")}</div></div>` : ""}
      ${msgLine()}
      <details${ui.fronts ? " open" : ""} data-act="fronts"><summary class="k">Fronts: add, on/off, names, colours, directions</summary><div class="fw-cards">${s.fronts.map((f) => frontCard(s, v, f)).join("")}<button class="btn fw-add" data-act="addfront">+ New front</button></div></details>
      ${pwPanel()}
    </section>`;
  }
  function frontCard(s, v, f) {
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"], mine = v.ids.filter((i) => v.reg[i] === f.id).length, id = esc(f.id);
    return `<div class="fw-fcard" style="--c:${f.color};opacity:${f.on ? 1 : 0.45}">
      <div class="row"><span class="fw-dot"></span><input class="txt" id="fw-name-${id}" maxlength="28" aria-label="Front name" value="${esc(f.name)}" data-act="rename" data-f="${id}"><button class="btn" data-act="toggle" data-f="${id}" aria-pressed="${f.on}">${f.on ? "On" : "Off"}</button><button class="btn" data-act="shield" data-f="${id}" aria-pressed="${f.shield}" title="When on, players can't attack this front's nodes. They can still knock its troops off their own.">${shieldIcon()}<span>${f.shield ? "Shielded" : "Shield"}</span></button><span class="row tight" role="group" aria-label="Side">${Object.entries(SIDE).map(([k, w]) => `<button class="btn" style="--c:${k === "friend" ? OURS : k === "neutral" ? GREY : RED}" data-act="side" data-f="${id}" data-v="${k}" aria-pressed="${sideOf(f) === k}" title="${{ enemy: "Attacks the players.", friend: "Fights on the players' side: never moves onto their nodes, only attacks enemy fronts, and players can send troops to help it hold its nodes.", neutral: "Fights nobody and only holds its ground. Players and enemy fronts can take its nodes." }[k]}"><span>${w.btn}</span></button>`).join("")}</span><button class="btn" style="--c:${RED}" data-act="unfront" data-f="${id}" aria-label="Remove ${esc(f.name)}">✕</button></div>
      <div class="row tight">${W.PALETTE.map((c, k) => `<button class="sw" style="background:${c}" aria-label="${PALETTE_NAMES[k]}" aria-pressed="${c === f.color}" data-act="color" data-f="${id}" data-v="${c}"></button>`).join("")}<label class="wheel" data-on="${!W.PALETTE.includes(f.color)}" title="Any colour" style="--pick:${f.color}"><input type="color" aria-label="Pick any colour" value="${f.color}" data-act="color" data-f="${id}"></label></div>
      <label class="row"><span class="k lab">Direction</span><input type="range" min="0" max="355" step="5" value="${f.dir}" data-act="dir" data-f="${id}"><span class="k val" data-out>${f.dir}° ${dirs[Math.round(f.dir / 45) % 8]}</span></label>
      <label class="row"><span class="k lab">Width</span><input type="range" min="30" max="150" step="5" value="${f.span}" data-act="span" data-f="${id}"><span class="k val" data-out>${f.span}°</span></label>
      ${frontMore(s, f)}
      <p class="k">${f.on ? `${mine} nodes in its region · ${s.own.filter((o, i) => o === "f" && s.of[i] === f.id).length} held · ${W.spare(s, f.id)} banked` : "Off: not in this war. Its settings are kept."}</p>
    </div>`;
  }
  const PERSONAS = { Balanced: { attack: 1, tough: 1, heal: 1 }, Swarm: { attack: 1.5, tough: 0.75, heal: 1 }, Fortress: { attack: 0.75, tough: 1.75, heal: 1 }, Medics: { attack: 1, tough: 1, heal: 2.5 }, Berserk: { attack: 2, tough: 0.5, heal: 0 } };
  const PILOTS = { Probe: { every: 4, commit: 10, waves: 1, target: "weak" }, Siege: { every: 2, commit: 20, waves: 2, target: "weak" }, Blitz: { every: 1, commit: 35, waves: 1, target: "core" }, Swarm: { every: 3, commit: 25, waves: 5, target: "random" }, Hunter: { every: 2, commit: 25, waves: 2, target: "orders" } };
  const TARGETS = { weak: "Weakest", core: "Near the core", orders: "Major orders", random: "Random" };
  const AIM = { weak: (t) => `weakest ${t}`, core: (t) => `${t} closest to Core Systems`, orders: (t) => `major-order ${t}`, random: (t) => `random ${t}` };
  const sameAs = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);
  function autoText(s, f) {
    const a = f.auto, now = Math.floor((W.spare(s, f.id) * a.commit) / 100), next = a.every - (s.hours % a.every) || a.every;
    return `Every ${a.every === 1 ? "hour" : `${a.every} hours`} it moves ${a.commit}% of its bank (${now} troops right now) onto ${a.waves === 1 ? "its" : `up to ${a.waves} of its`} ${AIM[a.target](a.waves === 1 ? "target" : "targets")}${a.fronts ? ", other fronts included" : ""}. Next wave in ${next}h.`;
  }
  // personality, auto-pilot and story: tucked under "More" so the card stays short
  function frontMore(s, f) {
    const id = esc(f.id), open = ui.more[f.id], a = f.auto;
    const chip = (label, act, on, extra = "") => `<button class="btn chip" data-act="${act}" data-f="${id}" data-v="${esc(label)}" aria-pressed="${on}"${extra}><span>${label}</span></button>`;
    const slider = (act, k, lo, hi, step, val, out) => `<label class="row"><span class="k lab">${out[0]}</span><input type="range" min="${lo}" max="${hi}" step="${step}" value="${val}" data-act="${act}" data-k="${k}" data-f="${id}"><span class="k val" data-out data-unit="${out[1]}">${out[2](val)}</span></label>`;
    return `<details${open ? " open" : ""} data-act="more" data-f="${id}" class="fw-more"><summary class="k">More: personality, auto-pilot, story</summary>
      <div class="fw-sub"><p class="k slash">Personality</p>
        <div class="row tight">${Object.entries(PERSONAS).map(([n, t]) => chip(n, "persona", sameAs(f, t))).join("")}</div>
        ${slider("trait", "attack", 0.25, 2, 0.25, f.attack, ["Attack", "×", (x) => `×${x}`])}
        ${slider("trait", "tough", 0.25, 2, 0.25, f.tough, ["Toughness", "×", (x) => `×${x}`])}
        ${slider("trait", "heal", 0, 3, 0.25, f.heal, ["Healing", "×", (x) => `×${x}`])}
        <p class="k">Attack: how fast its troops drain player nodes. Toughness: player hits on its nodes are divided by this. Healing: how fast its nodes heal.</p></div>
      <div class="fw-sub"><div class="row sb"><p class="k slash">Auto-pilot</p><button class="btn${a.on ? " solid" : ""}" style="--c:${f.color}" data-act="autoon" data-f="${id}" aria-pressed="${a.on}"><span>${a.on ? "On" : "Off"}</span></button></div>
        <div class="row tight">${Object.entries(PILOTS).map(([n, t]) => chip(n, "pilot", a.on && sameAs(a, t))).join("")}</div>
        <p class="fw-auto-text">${a.on ? esc(autoText(s, f)) : "Off. Pick a style above to switch it on, then fine-tune it below."}</p>
        <details class="fw-fine" data-act="fine" data-f="${id}"${ui.fine[f.id] ? " open" : ""}><summary class="k">Fine-tune</summary>
          ${slider("autoset", "every", 1, 12, 1, a.every, ["Every", "h", (x) => `${x}h`])}
          ${slider("autoset", "commit", 5, 60, 5, a.commit, ["Bank used", "%", (x) => `${x}%`])}
          ${slider("autoset", "waves", 1, 6, 1, a.waves, ["Nodes", "", (x) => `${x}`])}
          <div class="row tight"><span class="k lab">Targets</span>${Object.entries(TARGETS).map(([k, t]) => `<button class="btn chip" data-act="autotarget" data-f="${id}" data-v="${k}" aria-pressed="${a.target === k}"><span>${t}</span></button>`).join("")}</div>
          <div class="row"><button class="btn chip" data-act="autofronts" data-f="${id}" aria-pressed="${a.fronts}"><span>${a.fronts ? "Also attacks other fronts" : "Leaves other fronts alone"}</span></button></div>
        </details></div>
      <div class="fw-sub"><p class="k slash">Story</p><textarea class="txt" id="fw-bio-${id}" maxlength="600" rows="4" data-act="bio" data-f="${id}" placeholder="Who are they? Players see this when they tap the front's name on the map.">${esc(f.bio)}</textarea><p class="k">Saved when you click away.</p></div>
    </details>`;
  }
  // moves set to happen by themselves later
  function queuePanel(s, v) {
    if (!s.queue?.length) return "";
    const when = (t) => new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
    const what = (m) => m[0] === "place" ? `${v.fn(m[1].front)} +${m[1].n} ${m[1].node}` : m[0] === "pull" ? `pull ${m[1].n} ${m[1].node}` : m[0] === "say" ? `“${m[1].text}”` : m[0];
    return `<div class="fw-plan fw-queue"><p class="k slash">Scheduled</p>${s.queue.map((q) => `<div class="row fw-plan-row"><span class="k">⏱ ${esc(when(q.at))}</span><span>${esc(q.moves.map(what).join(" · ").slice(0, 160))}</span><button class="btn" style="--c:${RED}" data-act="unschedule" data-id="${esc(q.id)}"><span>Cancel</span></button></div>`).join("")}</div>`;
  }
  function schedRow() {
    const soon = new Date(Date.now() + 3600000), pad = (n) => String(n).padStart(2, "0");
    const local = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:00`;
    return `<div class="fw-sched"><div class="row"><span class="k">Or at</span><input class="txt" type="datetime-local" id="fw-when" value="${local}" aria-label="When"><input class="txt" id="fw-say" maxlength="280" placeholder="War log line at that time (optional)" aria-label="War log line"><button class="btn" style="--c:${RED}" data-act="schedule"><span>⏱ Schedule</span></button></div></div>`;
  }
  function planPanel(s, v) {
    if (!ui.plan.length) return `<p class="k">Ready several moves to push them together, now or at a set time: tap a node, then “+ Ready”.</p>${queuePanel(s, v)}`;
    const per = {}; for (const p of ui.plan) if (p.type === "place") per[p.front] = (per[p.front] ?? 0) + p.n;
    const over = Object.entries(per).filter(([f, n]) => n > W.spare(s, f));
    return `<div class="fw-plan"><div class="row sb"><p class="k slash">Ready to push · ${ui.plan.length} move${ui.plan.length > 1 ? "s" : ""}</p><p class="k">${Object.entries(per).map(([f, n]) => `${esc(v.fn(f))} ${n} of ${W.spare(s, f)} banked`).join(" · ")}</p></div>
      ${ui.plan.map((p, k) => `<div class="row fw-plan-row" style="--c:${p.type === "place" ? v.fc(p.front) : RED}"><span class="fw-dot"></span><button class="link" data-act="planpick" data-k="${k}">${esc(p.node)}</button><span>${p.type === "place" ? `${esc(v.fn(p.front))} moves ${p.n} on` : `pull ${p.n} off`}</span><button class="btn" data-act="planminus" data-k="${k}" aria-label="10 fewer">−10</button><button class="btn" data-act="planplus" data-k="${k}" aria-label="10 more">+10</button><button class="btn" style="--c:${RED}" data-act="planrm" data-k="${k}" aria-label="Remove">✕</button></div>`).join("")}
      ${over.length ? `<p class="fw-msg">${over.map(([f]) => `${esc(v.fn(f))} hasn't banked that many.`).join(" ")}</p>` : ""}
      <div class="row"><button class="btn solid" style="--c:${RED}" data-act="push"${over.length ? " disabled" : ""}>Push all ${ui.plan.length} now</button><button class="btn" data-act="planclear">Clear</button></div>${schedRow()}</div>${queuePanel(s, v)}`;
  }
  function pwPanel() {
    return `<details${ui.pw ? " open" : ""} data-act="pwbox"><summary class="k">Admin passwords (${locks.length})</summary><div class="fw-pw">
      <p class="k">A password opens Enemy command without the GitHub key. Anyone with one can do everything the key can, posts on the board included. New and removed passwords take effect a few minutes after you save them.</p>
      ${locks.map((l) => `<div class="row"><span class="fw-pw-name">${esc(l.name)}</span><button class="btn" style="--c:${RED}" data-act="unlock" data-id="${esc(l.id)}">Remove</button></div>`).join("") || '<p class="k">No passwords yet.</p>'}
      ${ui.adminName ? '<p class="k">Sign in with the GitHub key to add passwords.</p>' : `<div class="row"><input class="txt" id="fw-pw-name" maxlength="24" placeholder="Name, e.g. Joel" aria-label="Name for this password"><input class="txt" id="fw-pw-new" type="password" autocomplete="new-password" placeholder="Password" aria-label="New password"><button class="btn solid" data-act="lock">Add password</button></div>`}
    </div></details>`;
  }
  const msgLine = () => (ui.msg ? `<p class="fw-msg${ui.msgOk ? " ok" : ""}" role="status">${esc(ui.msg)}</p>` : "");

  function mapSvg(s, v) {
    const { base, fx, live } = mapParts(s, v), z = ui.zoom ?? FULL, vb = `viewBox="${f1(z.x)} ${f1(z.y)} ${f1(z.w)} ${f1(z.w)}"`;
    return `<section class="hud fw-map${ui.zoom ? " zoomed" : ""}"><div class="fw-zoom" role="group" aria-label="Zoom the map"><button class="btn" data-act="zin" aria-label="Zoom in">+</button><button class="btn" data-act="zout" aria-label="Zoom out">−</button><button class="btn" data-act="zreset" aria-label="Whole map"${ui.zoom ? "" : " disabled"}>⟲</button></div><div class="fw-stack"><svg ${vb} class="fw-under" aria-hidden="true">${base}</svg><svg ${vb} class="fw-under" aria-hidden="true">${fx}</svg><svg ${vb} class="fw-top" role="img" aria-label="Battle map. Core Systems in the centre, nodes around it. Tap a node to select it.">${live}</svg></div>${cardHtml(s, v)}<div class="fw-card hover" id="fw-hcard" aria-hidden="true" hidden></div></section>`;
  }
  // ---- the node card ----
  // Picking a node (or hovering one) shows what it is and what to do right on the map, with a Send button for
  // a player signed in from Discord, which never sends more than the node needs. The card is placed beside the
  // node, never over it, on the side where it hides the fewest nodes that matter (being fought over, hurt, under
  // attack or in the major order); if there's no room on the map, it sits under the map.
  let last = null; // { s, v } as last drawn, for the hover card
  function cardBody(s, v, i, live) {
    const { fn, colOf, needTo, ally, neut, touching, toFall, orderAt } = v, own = s.own[i], n = needTo(i);
    const color = own === "f" ? colOf(i) : OURS, P1 = !v.A && signedIn() && W.canSend(s, i), pool = s.troops;
    const who = own === "f" ? `${fn(s.of[i])}${ally(i) ? " · Ally" : neut(i) ? " · Neutral" : ""}` : "Ours";
    const what = s.war !== "on" ? "No war right now."
      : s.paused ? "The war is paused."
      : own === "f" && !ally(i) && W.shielded(s, i) ? `${fn(s.of[i])} is shielded: it can't be attacked right now.`
      : own === "u" ? (s.them[i] ? `${fn(s.tf[i])} is on it with ${s.them[i]} troops${toFall(i) != null ? ` and takes it in ${toFall(i)}h` : ""}. Send ${n} to push them off and repair it.` : s.hp[i] < 100 ? `Damaged. Send ${n} to repair it.` : "Ours and safe. Nothing to do here.")
      : ally(i) ? (s.atk[i] ? `${fn(s.af[i])} is attacking our ally. Send ${n} to save it.` : s.hp[i] < 100 ? `Our ally's node is hurt. Send ${n} to repair it.` : "Our ally's. Nothing to do here.")
      : touching(i) ? `Send ${n} troops to take it.${s.them[i] ? ` ${s.them[i]} of theirs on it go first.` : ""}`
      : "Behind enemy lines. Take a node next to it first.";
    const stat = (k, val, c = "") => `<div><p class="k">${k}</p><p class="v"${c ? ` style="color:${c}"` : ""}>${val}</p></div>`;
    let act = "";
    if (live && P1) {
      const max = Math.max(1, Math.min(pool, n)), cur = ui.camt?.node === i ? Math.min(ui.camt.n, max) : max;
      act = !pool ? `<p class="k">The pool is empty. Buy troops below, or earn them in the Discord.</p>`
        : ui.player.wait ? `<p class="k">You can send again in ${ui.player.wait}s.</p>`
        : `<div class="row fw-camt"><input class="num" type="number" min="1" max="${max}" value="${cur}" data-card="amt" aria-label="How many troops"><button class="btn solid" style="--c:${OURS}" data-act="csend"><span>Send</span></button></div><p class="k">${n > pool ? `Needs ${n}; the pool has ${pool}.` : `Needs ${n} · pool ${pool}`}</p>`;
    } else if (live && !v.A && W.canSend(s, i) && s.war === "on" && !s.paused) {
      act = me() ? "" : `<p class="k">Log in with Discord below to send troops.</p>`;
    }
    return `<div class="row sb"><b class="fw-cname">${esc(N[i].name)}</b>${live ? `<button class="fw-cx" data-act="cardclose" aria-label="Close">✕</button>` : ""}</div>
      <p class="k" style="color:${color}">${esc(who)}${orderAt(i) ? ` · Major order: ${orderAt(i).kind}` : ""}</p>
      <div class="fw-cstats">${stat("HP", Math.ceil(s.hp[i]), s.hp[i] < 40 ? RED : s.hp[i] < 75 ? EDIT : "")}${ally(i) ? stat("Attackers", s.atk[i], s.atk[i] ? v.fc(s.af[i]) : "") : stat("Enemy troops", s.them[i], s.them[i] ? v.fc(s.tf[i]) : "")}</div>
      <p class="fw-cwhat">${esc(what)}</p>${act}`;
  }
  function cardHtml(s, v) {
    last = { s, v };
    const i = ui.pick;
    if (i == null || groupOn() || doze) return "";
    return `<div class="fw-card" id="fw-card" style="--hl:${s.own[i] === "f" ? v.colOf(i) : OURS}" role="dialog" aria-label="${esc(N[i].name)}">${cardBody(s, v, i, true)}</div>`;
  }
  // which nodes count as busy: hiding one of these behind the card costs far more than hiding a quiet one
  function busy(s, v, j) {
    return j === HQ || s.them[j] > 0 || s.atk[j] > 0 || s.hp[j] < 100 || v.orderAt(j) || v.touching(j) || v.border(j);
  }
  function placeCard(card, i) {
    const map = box?.querySelector(".fw-map"), svg = map?.querySelector(".fw-top");
    if (!card || !svg || i == null || !last) return;
    card.classList.remove("docked"); card.style.left = card.style.top = "";
    const mr = map.getBoundingClientRect(), sr = svg.getBoundingClientRect(), z = ui.zoom ?? FULL, k = sr.width / z.w;
    const at = (j) => ({ x: sr.left - mr.left + (N[j].x - z.x) * k, y: sr.top - mr.top + (N[j].y - z.y) * k });
    const me0 = at(i), w = card.offsetWidth, h = card.offsetHeight, pad = 6, gap = 14, rNode = Math.max(14, 24 * k);
    const L = sr.left - mr.left + pad, T = sr.top - mr.top + pad, R = sr.right - mr.left - pad, B = sr.bottom - mr.top - pad;
    if (me0.x < L || me0.x > R || me0.y < T || me0.y > B || w > R - L) { card.classList.add("docked"); return; }
    const d = rNode + gap, spots = [
      [me0.x + d, me0.y - h / 2], [me0.x - d - w, me0.y - h / 2], [me0.x - w / 2, me0.y + d], [me0.x - w / 2, me0.y - d - h],
      [me0.x + d, me0.y - h + rNode], [me0.x + d, me0.y - rNode], [me0.x - d - w, me0.y - h + rNode], [me0.x - d - w, me0.y - rNode],
      [me0.x + d * 0.7, me0.y + d * 0.7], [me0.x - d * 0.7 - w, me0.y + d * 0.7], [me0.x + d * 0.7, me0.y - d * 0.7 - h], [me0.x - d * 0.7 - w, me0.y - d * 0.7 - h]
    ];
    const pts = N.map((_, j) => j).filter((j) => j !== i).map((j) => ({ ...at(j), busy: busy(last.s, last.v, j) }));
    let best = null;
    spots.forEach(([x, y], n) => {
      x = Math.min(Math.max(x, L), R - w); y = Math.min(Math.max(y, T), B - h);
      // never over the picked node itself
      if (me0.x > x - rNode && me0.x < x + w + rNode && me0.y > y - rNode && me0.y < y + h + rNode) return;
      if (y + h > B + 0.5 || y < T - 0.5) return;
      let cost = n * 0.01; // ties go to the first side listed: right, then left, below, above
      for (const p of pts) if (p.x > x - 10 && p.x < x + w + 10 && p.y > y - 10 && p.y < y + h + 10) cost += p.busy ? 100 : 1;
      if (!best || cost < best.cost) best = { x, y, cost };
    });
    if (!best) { card.classList.add("docked"); return; }
    card.style.left = `${Math.round(best.x)}px`; card.style.top = `${Math.round(best.y)}px`;
  }
  function placeCards() {
    placeCard(box?.querySelector("#fw-card"), ui.pick);
    const hc = box?.querySelector("#fw-hcard");
    if (hc && !hc.hidden) placeCard(hc, Number(hc.dataset.node));
  }
  function hoverCard(i) {
    const hc = box?.querySelector("#fw-hcard"), pinned = box?.querySelector("#fw-card");
    if (!hc || !last) return;
    if (i == null || i === ui.pick || matchMedia("(hover: none)").matches) { hc.hidden = true; if (pinned) pinned.style.visibility = ""; return; }
    hc.dataset.node = i;
    hc.style.setProperty("--hl", last.s.own[i] === "f" ? last.v.colOf(i) : OURS);
    hc.innerHTML = cardBody(last.s, last.v, i, false) + `<p class="k">Click for more${!last.v.A && signedIn() && W.canSend(last.s, i) ? " and to send troops" : ""}.</p>`;
    hc.hidden = false;
    if (pinned) pinned.style.visibility = "hidden";
    placeCard(hc, i);
  }

  // ---- zoom ----
  // ui.zoom: { x, y, w } in map units (the whole map is FULL), or null for the whole map. Gestures change the
  // three layers' viewBox straight away; render() draws them with ui.zoom too, so a redraw keeps the view.
  const FULL = { x: -40, y: -40, w: 1080 }, MIN_W = 160;
  function clampZoom(z) {
    if (!z || z.w >= FULL.w) return null;
    const w = Math.max(MIN_W, z.w);
    return { w, x: Math.min(Math.max(z.x, FULL.x), FULL.x + FULL.w - w), y: Math.min(Math.max(z.y, FULL.y), FULL.y + FULL.w - w) };
  }
  function applyZoom() {
    const z = ui.zoom ?? FULL, map = box?.querySelector(".fw-map");
    if (!map) return;
    for (const svg of map.querySelectorAll(".fw-stack > svg")) svg.setAttribute("viewBox", `${f1(z.x)} ${f1(z.y)} ${f1(z.w)} ${f1(z.w)}`);
    map.classList.toggle("zoomed", Boolean(ui.zoom));
    placeCards();
    const r = map.querySelector('[data-act="zreset"]'); if (r) r.disabled = !ui.zoom;
  }
  // zoom by a factor around a point in map units (default: the middle of the view)
  function zoomBy(k, cx, cy) {
    const z = ui.zoom ?? FULL, w = z.w * k;
    cx ??= z.x + z.w / 2; cy ??= z.y + z.w / 2;
    ui.zoom = clampZoom({ w, x: cx - (cx - z.x) * (w / z.w), y: cy - (cy - z.y) * (w / z.w) });
    applyZoom();
  }
  // a point on screen, in map units
  function mapPoint(svg, clientX, clientY) {
    const b = svg.getBoundingClientRect(), z = ui.zoom ?? FULL;
    return { x: z.x + ((clientX - b.left) / b.width) * z.w, y: z.y + ((clientY - b.top) / b.height) * z.w, scale: z.w / b.width };
  }
  // wheel to zoom; drag to pan (a drag isn't a tap: the click after it is dropped); two fingers to pinch
  function wireZoom() {
    const pts = new Map();
    let drag = null, moved = false, pinch = null;
    const top = () => box.querySelector(".fw-map .fw-top");
    box.addEventListener("wheel", (e) => {
      const svg = e.target.closest?.(".fw-map .fw-stack") && top();
      if (!svg) return;
      e.preventDefault();
      const p = mapPoint(svg, e.clientX, e.clientY);
      zoomBy(Math.exp(Math.max(-1, Math.min(1, e.deltaY / (e.deltaMode ? 8 : 300)))), p.x, p.y);
    }, { passive: false });
    box.addEventListener("pointerdown", (e) => {
      if (!e.target.closest?.(".fw-map .fw-stack")) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, z: ui.zoom ?? FULL };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], svg = top();
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: ui.zoom ?? FULL, mid: mapPoint(svg, (a.x + b.x) / 2, (a.y + b.y) / 2) };
        drag = null;
      }
    });
    box.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const svg = top();
      if (!svg) return;
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 10) return;
        moved = true;
        const w = pinch.z.w * (pinch.d / d), k = w / pinch.z.w;
        ui.zoom = clampZoom({ w, x: pinch.mid.x - (pinch.mid.x - pinch.z.x) * k, y: pinch.mid.y - (pinch.mid.y - pinch.z.y) * k });
        return applyZoom();
      }
      if (!drag || !ui.zoom) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      const scale = drag.z.w / svg.getBoundingClientRect().width;
      ui.zoom = clampZoom({ w: drag.z.w, x: drag.z.x - dx * scale, y: drag.z.y - dy * scale });
      applyZoom();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("click", (e) => { if (moved && e.target.closest?.(".fw-map .fw-stack")) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
  function mapParts(s, v) {
    const { ids, FR, fc, colOf, orderAt, rate, touching, border, open } = v;
    const hacks = FR.filter(isHack), guards = FR.filter((f) => isGuard(f) && !isHack(f)), guardAt = (i) => guards.find((f) => holds(f, i)), labs = FR.filter((f) => isLab(f) && !isHack(f) && !isGuard(f)), labAt = (i) => labs.find((f) => holds(f, i)), holds = (f, i) => s.own[i] === "f" && s.of[i] === f.id, hackAt = (i) => hacks.find((f) => holds(f, i));
    const arcs = FR.map((f) => {
      const lower = Math.cos((f.dir * Math.PI) / 180) < -0.2, R = lower ? 526 : 512;
      const mine = ids.filter((i) => v.reg[i] === f.id), held = mine.filter((i) => s.own[i] === "f").length;
      const label = `${SIDE[sideOf(f)].rim}${f.name.toUpperCase()} · ${held}/${mine.length}`;
      // the name's own path, as long as the name needs (about 16 a letter): text past the end of its path isn't drawn, so it can't use the rim's width
      const wide = Math.min(340, ((label.length * 16 + 20) / R) * (180 / Math.PI)), [x0, y0] = P(f.dir - wide / 2, R), [x1, y1] = P(f.dir + wide / 2, R), big = wide > 180 ? 1 : 0;
      return { id: `fw-arc-${f.id}`, fid: f.id, name: f.name, color: f.color, label, d: lower ? `M${f1(x1)} ${f1(y1)}A${R} ${R} 0 ${big} 0 ${f1(x0)} ${f1(y0)}` : `M${f1(x0)} ${f1(y0)}A${R} ${R} 0 ${big} 1 ${f1(x1)} ${f1(y1)}` };
    });
    const wedges = FR.map((f) => {
      const r = RIM - 4, [x0, y0] = P(f.dir - f.span / 2, r), [x1, y1] = P(f.dir + f.span / 2, r);
      const line = `<path d="M${f1(x0)} ${f1(y0)}A${r} ${r} 0 ${f.span > 180 ? 1 : 0} 1 ${f1(x1)} ${f1(y1)}" fill="none" stroke="${f.color}" stroke-width="${isHack(f) ? 9 : isGuard(f) ? 7 : 5}"${isHack(f) ? ' stroke-dasharray="22 3 4 3 10 3 3 3 3 3"' : isGuard(f) ? ' stroke-dasharray="46 5"' : ""}/>`;
      if (labs.includes(f) && !f.shield) { const d = rimWave(f); return `<path d="${d}" fill="none" stroke="${f.color}" stroke-width="7" stroke-opacity=".18"/><path d="${d}" fill="none" stroke="${f.color}" stroke-width="3"/>`; }
      if (!f.shield) return line;
      // shielded: a barrier just outside the rim, capped by a shield at each end
      const rb = RIM + 9, [bx0, by0] = P(f.dir - f.span / 2, rb), [bx1, by1] = P(f.dir + f.span / 2, rb);
      const barrier = `<path d="M${f1(bx0)} ${f1(by0)}A${rb} ${rb} 0 ${f.span > 180 ? 1 : 0} 1 ${f1(bx1)} ${f1(by1)}" fill="none" stroke="${f.color}" stroke-width="2" stroke-dasharray="10 4 2 4" stroke-opacity=".8"/>`;
      const cap = (deg) => { const [x, y] = P(deg, RIM + 2); return `<use href="#fw-shield" x="${f1(x - 26)}" y="${f1(y - 31)}" width="52" height="62" style="color:${f.color};filter:drop-shadow(0 0 6px ${f.color}) drop-shadow(0 0 2px #fff)"/>`; };
      return line + barrier + cap(f.dir - f.span / 2) + cap(f.dir + f.span / 2);
    }).join("");
    let flicker = ""; // corrupted cells and shield plates that light up; they go in the live layer
    const terr = [["u", OURS], ...FR.filter((f) => !isHack(f) && !isGuard(f)).map((f) => [f.id, f.color])].map(([k, c]) => `<g filter="url(#fw-terr)" fill="${c}">${ids.filter((i) => (k === "u" ? s.own[i] === "u" : s.of[i] === k)).map((i) => `<circle cx="${f1(N[i].x)}" cy="${f1(N[i].y)}" r="38"/>`).join("")}</g>`).join("") + labs.map((f) => {
      const mine = ids.filter((i) => holds(f, i)), blob = (rad) => `<g filter="url(#fw-terr)" fill="${f.color}">${mine.map((i) => `<circle cx="${f1(N[i].x)}" cy="${f1(N[i].y)}" r="${rad}"/>`).join("")}</g>`;
      flicker += mine.map((i, k) => `<circle cx="${f1(N[i].x)}" cy="${f1(N[i].y)}" r="32" class="fw-ripple" fill="none" stroke="${f.color}" stroke-width="2" style="animation-delay:-${f1((k * 1.7) % 5)}s"/>`).join("");
      return `${blob(30)}<path d="${mine.map((i) => ring(N[i].x, N[i].y, 34)).join("")}" fill="url(#fw-dots-${esc(f.id)})"/>`;
    }).join("") + guards.map((f) => {
      const { plates, edge, wave } = guardPlates(ids.filter((i) => holds(f, i)), W.GRAPH.edges.filter(([a, b]) => holds(f, a) && holds(f, b)));
      flicker += wave.map((d, k) => `<path d="${d}" class="fw-plate" fill="${f.color}" style="animation-delay:${k * 1.2 - 4.8}s"/>`).join("");
      return `<path d="${plates}" fill="${f.color}" fill-opacity=".13" stroke="${f.color}" stroke-width="1" stroke-opacity=".4"/><path d="${edge}" fill="none" stroke="${f.color}" stroke-width="8" stroke-opacity=".16"/><path d="${edge}" fill="none" stroke="${f.color}" stroke-width="2.5" stroke-linecap="round"/>`;
    }).join("") + hacks.map((f) => {
      const { fill, edge, bad, spill } = hackCells(ids.filter((i) => holds(f, i)), W.GRAPH.edges.filter(([a, b]) => holds(f, a) && holds(f, b)));
      flicker += bad.map((d, k) => `<path d="${d}" class="fw-bad" fill="${f.color}" fill-opacity=".5" style="animation-delay:-${k * 0.9}s"/>`).join("");
      return `<path d="${fill}" fill="${f.color}" fill-opacity=".17"/><path d="${fill}" fill="url(#fw-bits-${esc(f.id)})"/><path d="${edge}" fill="none" stroke="${f.color}" stroke-width="9" stroke-opacity=".16"/><path d="${edge}" fill="none" stroke="${f.color}" stroke-width="2" stroke-linecap="square"/><path d="${spill}" fill="${f.color}" fill-opacity=".75"/>`;
    }).join("");
    const edges = W.GRAPH.edges.map(([a, b]) => {
      const fa = s.own[a] === "f", line = fa !== (s.own[b] === "f"), hack = hackAt(a);
      if (hack && holds(hack, b)) { const d = tracePath(N[a], N[b]); return `<path d="${d}" fill="none" stroke="${hack.color}" stroke-width="2" stroke-opacity=".6"/><path d="${d}" class="fw-data" fill="none" stroke="#ffd9d9" stroke-width="3" stroke-dasharray="5 55" style="animation-delay:-${(a * 7 + b * 3) % 24 / 10}s"/>`; }
      const lab = labAt(a);
      if (lab && holds(lab, b)) { const d = wavePath(N[a], N[b]); return `<path d="${d}" fill="none" stroke="${lab.color}" stroke-width="2" stroke-opacity=".75"/><path d="${d}" class="fw-data" fill="none" stroke="#ffe3fb" stroke-width="3" stroke-linecap="round" stroke-dasharray="8 52" style="animation-delay:-${(a * 5 + b) % 24 / 10}s"/>`; }
      const guard = guardAt(a);
      if (guard && holds(guard, b)) { const l = `x1="${f1(N[a].x)}" y1="${f1(N[a].y)}" x2="${f1(N[b].x)}" y2="${f1(N[b].y)}"`; return `<line ${l} stroke="${guard.color}" stroke-width="5" stroke-opacity=".75"/><line ${l} stroke="#03161a" stroke-width="2"/>`; }
      // guard post against intruder: a firewall across the wire between them
      const g = guard ?? guardAt(b);
      if (g && (hack || hackAt(b))) {
        const mx = (N[a].x + N[b].x) / 2, my = (N[a].y + N[b].y) / 2, deg = f1((Math.atan2(N[b].y - N[a].y, N[b].x - N[a].x) * 180) / Math.PI), bad = hack ?? hackAt(b), [gx, ex] = guard ? [N[a], N[b]] : [N[b], N[a]];
        return `<path d="M${f1(gx.x)} ${f1(gx.y)}L${f1(mx)} ${f1(my)}" stroke="${g.color}" stroke-width="3"/><path d="M${f1(ex.x)} ${f1(ex.y)}L${f1(mx)} ${f1(my)}" class="fw-data hot" stroke="${bad.color}" stroke-width="4" stroke-dasharray="10 10"/><g transform="translate(${f1(mx)} ${f1(my)}) rotate(${deg})" style="filter:drop-shadow(0 0 5px ${g.color})"><path d="M-3 -13V13M3 -13V13" stroke="${g.color}" stroke-width="3"/></g>`;
      }
      // an open front line of theirs: malware running from their node into ours
      const from = line ? (hack ? a : hackAt(b) ? b : null) : null, to = from === a ? b : a, evil = from == null ? "" : `<path d="M${f1(N[from].x)} ${f1(N[from].y)}L${f1(N[to].x)} ${f1(N[to].y)}" class="fw-data hot" fill="none" stroke="${hackAt(from).color}" stroke-width="7" stroke-dasharray="14 16" stroke-opacity=".85"/>`;
      return `${evil}<line x1="${f1(N[a].x)}" y1="${f1(N[a].y)}" x2="${f1(N[b].x)}" y2="${f1(N[b].y)}"${line ? ' class="flow"' : ""} stroke="${line ? "#fff" : fa ? colOf(a) : OURS}" stroke-width="${line ? 2.5 : 1.5}" stroke-opacity="${line ? 0.9 : fa ? 0.45 : 0.28}"${line ? ' stroke-dasharray="8 6"' : ""}/>`;
    }).join("");
    const nodes = ids.filter((i) => i !== HQ).map((i) => {
      const n = N[i], foe = s.own[i] === "f", front = touching(i) || border(i), c = 2 * Math.PI * 15, lost = 100 - s.hp[i], col = colOf(i);
      return `<g class="fw-node" data-node="${i}" tabindex="0" role="button" aria-label="${n.name}"><circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="20" fill="transparent"/><path d="${hackAt(i) ? chipPath(n.x, n.y, front ? 9 : 6.5) : guardAt(i) ? guardPath(n.x, n.y, 10) : labAt(i) ? ring(n.x, n.y, front ? 9 : 7) : hexPath(n.x, n.y, front ? 10 : 7)}" fill="${foe ? `color-mix(in srgb, ${col} ${front ? 55 : 30}%, #000)` : front ? "#0a2a18" : "#04100a"}" stroke="${foe ? col : front ? OURS : "#2f8a5a"}" stroke-width="${front ? 2.5 : 1.5}"${front ? ` style="filter:drop-shadow(0 0 5px ${foe ? col : OURS})"` : ""}/>${hackAt(i) ? `<rect x="${f1(n.x - (front ? 3.5 : 2))}" y="${f1(n.y - (front ? 3.5 : 2))}" width="${front ? 7 : 4}" height="${front ? 7 : 4}" fill="${front ? "#fff" : col}"${front ? ' class="ping"' : ""} pointer-events="none"/>` : guardAt(i) ? `<path d="M${f1(n.x)} ${f1(n.y - 5)}L${f1(n.x + 4)} ${f1(n.y)}L${f1(n.x)} ${f1(n.y + 5)}L${f1(n.x - 4)} ${f1(n.y)}Z" fill="#e8feff" pointer-events="none"/>` : labAt(i) ? `<g fill="none" pointer-events="none"><circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="${front ? 4 : 2.5}" fill="#ffe3fb"/><circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="15" stroke="${col}" stroke-width="1" stroke-opacity=".6"/><circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="15" class="fw-orbit" stroke="#fff" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="0.1 ${front ? 49.9 : 99.9}" style="animation-delay:-${(i % 7) / 2}s"/></g>` : ""}${lost > 0 ? `<circle cx="${f1(n.x)}" cy="${f1(n.y)}" r="15" fill="none" stroke="${foe ? OURS : col}" stroke-width="3" stroke-dasharray="${f1((c * lost) / 100)} ${f1(c)}" transform="rotate(-90 ${f1(n.x)} ${f1(n.y)})"/>` : ""}</g>`;
    }).join("");
    // wires in from beyond the rim to their outermost nodes, and their emblem on the rim
    const uplinks = hacks.map((f) => ids.filter((i) => i !== HQ && holds(f, i) && Math.hypot(N[i].x - 500, N[i].y - 500) > RIM - 110).map((i) => {
      const [x, y] = P((Math.atan2(N[i].x - 500, 500 - N[i].y) * 180) / Math.PI, RIM - 4), d = tracePath({ x, y }, N[i]);
      return `<g pointer-events="none"><path d="${d}" fill="none" stroke="${f.color}" stroke-width="2" stroke-opacity=".8"/><path d="${d}" class="fw-data" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="6 24"/></g>`;
    }).join("")).join("");
    const emblems = [...hacks, ...labs].map((f) => { const [x, y] = P(f.dir, RIM + 2); return `<g pointer-events="none" style="color:${f.color};filter:drop-shadow(0 0 7px ${f.color})"><use href="#${isHack(f) ? "fw-chip" : "fw-sigil"}" x="${f1(x - 31)}" y="${f1(y - 31)}" width="62" height="62"/></g>`; }).join("");
    const hc = 2 * Math.PI * 66, hl = 100 - s.hp[HQ], hqCol = s.own[HQ] === "f" ? colOf(HQ) : OURS;
    const hq = `<g class="fw-node" data-node="${HQ}" tabindex="0" role="button" aria-label="Core Systems"><circle cx="500" cy="500" r="60" fill="#020604" stroke="${hqCol}" stroke-opacity=".6" stroke-width="${ui.pick === HQ ? 4 : 2}"/>${hl > 0 ? `<circle cx="500" cy="500" r="66" fill="none" stroke="${colOf(HQ)}" stroke-width="4" stroke-dasharray="${f1((hc * hl) / 100)} ${f1(hc)}" transform="rotate(-90 500 500)"/>` : ""}<use href="#fw-logo" x="442" y="442" width="116" height="116" style="color:${hqCol};filter:drop-shadow(0 0 6px ${hqCol})"/></g><text x="500" y="592" class="fw-hq" fill="${hqCol}">CORE SYSTEMS</text>`;
    const marks = [
      ...ids.filter((i) => s.atk[i] > 0 && !orderAt(i)).map((i) => mark(i, fc(s.af[i]), "2 3", "ping", `⚔ ${s.atk[i]} · ${Math.ceil(s.hp[i])} HP`)),
      ...ids.filter((i) => (rate(i) > 0 || s.hp[i] < 100) && !orderAt(i) && !s.atk[i]).map((i) => mark(i, colOf(i), "6 5", rate(i) > 0 ? "ping" : "", `${Math.ceil(s.hp[i])} HP`)),
      ...(ui.onWay ?? []).map((x) => { const i = W.nodeOf(x.node); return i == null ? "" : mark(i, OURS, "3 4", "ping", `+${x.n} ON THE WAY`); }),
      ...ui.plan.map((p) => { const i = W.nodeOf(p.node); return i == null ? "" : mark(i, p.type === "place" ? fc(p.front) : RED, "3 4", "", `${p.type === "place" ? "+" : "−"}${p.n} READY`); }),
      ...(ui.admin && ui.rewind == null ? (s.queue ?? []).flatMap((q) => q.moves.filter((m) => m[0] === "place").map((m) => { const i = W.nodeOf(m[1].node); return i == null ? "" : mark(i, fc(m[1].front), "1 4", "", `⏱ +${m[1].n} ${new Date(q.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`); })) : []),
      ...open.map((o) => mark(o.node, "#fff", "", "ping", `${o.kind === "take" ? "▲ TAKE" : "■ HOLD"}${s.hp[o.node] < 100 ? ` ${Math.ceil(s.hp[o.node])}` : ""}`))
    ].join("");
    const counts = ids.filter((i) => s.them[i] > 0).map((i) => { const t = String(s.them[i]), w = 10 + t.length * 9, y = N[i].y - (i === HQ ? 78 : 30), c = fc(s.tf[i]); return `<g pointer-events="none"><rect x="${f1(N[i].x - w / 2)}" y="${f1(y)}" width="${w}" height="20" fill="#000" stroke="${c}" stroke-width="1.5"/><text x="${f1(N[i].x)}" y="${f1(y + 15)}" class="fw-count" fill="${c}">${t}</text></g>`; }).join("");
    const bracket = (i) => { const x = N[i].x, y = N[i].y, a = i === HQ ? 80 : 24, b = a * 0.45; return `<path d="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => `M${f1(x + sx * a)} ${f1(y + sy * (a - b))}V${f1(y + sy * a)}H${f1(x + sx * (a - b))}`).join("")}" fill="none" stroke="#fff" stroke-width="3" pointer-events="none"/>`; };
    const pick = groupOn() ? ui.group.map(bracket).join("") : ui.pick == null ? "" : bracket(ui.pick);
    // Three layers, bottom to top: the still part (stars, territory with its blur, rims) is painted once and kept;
    // then the cells, plates and ripples that light up; then the lines, nodes and marks. So the moving parts never
    // make the browser redraw the still ones. The defs sit in the first and serve all three.
    return {
      base: `<defs>${LOGO}${SHIELD}${hacks.length ? CHIP : ""}${labs.length ? SIGIL : ""}${labs.map(labDots).join("")}${hacks.map(hackBits).join("")}<filter id="fw-terr" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="12" result="b"/><feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" result="shape"/><feMorphology in="shape" operator="erode" radius="2" result="inner"/><feComposite in="shape" in2="inner" operator="out" result="edge"/><feComponentTransfer in="shape" result="fill"><feFuncA type="linear" slope="0.2"/></feComponentTransfer><feComponentTransfer in="edge" result="line"><feFuncA type="linear" slope="0.9"/></feComponentTransfer><feMerge><feMergeNode in="fill"/><feMergeNode in="line"/></feMerge></filter>
        <pattern id="fw-scan" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.5" height="6" fill="#000" fill-opacity=".35"/></pattern><clipPath id="fw-disc"><circle cx="500" cy="500" r="${RIM}"/></clipPath>
        ${arcs.map((a) => `<path id="${esc(a.id)}" d="${a.d}" fill="none"/>`).join("")}</defs>
      ${STARS}<circle cx="500" cy="500" r="${RIM}" fill="#020906"/>
      <g clip-path="url(#fw-disc)">${terr}<rect width="1000" height="1000" fill="url(#fw-scan)"/></g>
      <g fill="none" stroke="${OURS}" stroke-opacity=".08">${STATIC.rings}</g><g stroke="${OURS}">${STATIC.ticks}</g>
      <circle cx="500" cy="500" r="${RIM}" fill="none" stroke="${OURS}" stroke-opacity=".35" stroke-width="1.5"/>${STATIC.compass}
      ${wedges}`,
      fx: `<g clip-path="url(#fw-disc)" pointer-events="none">${flicker}</g>`,
      live: `${arcs.map((a) => `<text class="fw-arc" fill="${a.color}" pointer-events="bounding-box" data-act="frontinfo" data-f="${esc(a.fid)}" role="button" tabindex="0" aria-label="About ${esc(a.name)}"><textPath href="#${esc(a.id)}" startOffset="50%" text-anchor="middle">${esc(a.label)}</textPath></text>`).join("")}
      ${uplinks}${edges}${nodes}${hq}${emblems}${marks}${counts}${pick}`
    };
  }
  const mark = (i, color, dash, cls, label) => `<g class="${cls}" pointer-events="none"><circle cx="${f1(N[i].x)}" cy="${f1(N[i].y)}" r="${i === HQ ? 74 : 22}" fill="none" stroke="${color}" stroke-width="3"${dash ? ` stroke-dasharray="${dash}"` : ""}/><text x="${f1(N[i].x)}" y="${f1(N[i].y - (i === HQ ? 96 : 46))}" class="fw-mark" fill="${color}">${esc(label)}</text></g>`;

  // admin only, while the war runs and Edit board is off: tap nodes to gather a group, then ready them all at once
  const groupOn = () => ui.admin && ui.rewind == null && ui.multi && !ui.edit;
  const multiBtn = () => (ui.admin && !ui.edit ? `<button class="btn" data-act="multi" aria-pressed="${ui.multi}"><span>${ui.multi ? "Select several: on" : "Select several"}</span></button>` : "");
  function groupPanel(s, v) {
    const { fn, fc } = v, g = ui.group;
    const reach = (f) => g.filter((i) => canGroupPlace(s, i, f));
    const live = s.war === "on" && !s.paused;
    const max = Math.max(1, ...v.FR.map((f) => W.spare(s, f.id)), ...g.map((i) => s.them[i]));
    const amt = Math.max(1, Math.min(ui.amt, max));
    const btn = (label, c, act, extra = "") => `<button class="btn" style="--c:${c};border-color:${c};color:${c}" data-act="${act}"${extra}><span>${label}</span></button>`;
    const pulls = g.filter((i) => s.them[i] > 0);
    const acts = !live || !g.length ? "" : v.FR.map((f) => { const k = reach(f.id).length; return k ? btn(`+ Ready ${v.FR.length > 1 ? `${esc(f.name)} ` : ""}<span data-amt>${amt}</span> each on ${k}`, v.FR.length > 1 ? f.color : RED, "groupplace", ` data-f="${esc(f.id)}"`) : ""; }).join("")
      + (pulls.length ? btn(`+ Ready pull <span data-amt>${amt}</span> each off ${pulls.length}`, RED, "grouppull") : "");
    const quick = live ? v.FR.map((f) => btn(`All ${esc(f.name)} can hit`, fc(f.id), "groupall", ` data-f="${esc(f.id)}"`)).join("") : "";
    const unreach = g.filter((i) => !v.FR.some((f) => W.frontsFor(s, i).includes(f.id)) && !s.them[i]);
    return `<section class="hud pad fw-sel" style="--hl:#fff">
      <div class="row sb"><div><p class="k slash">Selected nodes</p><h3 class="h">${g.length ? `${g.length} node${g.length > 1 ? "s" : ""}` : "Tap nodes to add them"}</h3></div>${multiBtn()}</div>
      ${g.length ? `<p class="fw-hint">${g.map((i) => esc(N[i].name)).join(", ")}${unreach.length ? `. No front can reach ${unreach.map((i) => esc(N[i].name)).join(", ")}, so ${unreach.length > 1 ? "they are" : "it is"} skipped.` : "."}</p>` : `<p class="fw-hint">Tap a node again to drop it. Readied moves go in the list above; push them all at once.</p>`}
      ${g.length && live ? `<div class="row fw-amt" style="--c:${RED}"><span class="k">Troops each</span><input type="range" min="1" max="${max}" step="1" value="${amt}" data-act="amt" aria-label="Troops for each node"><input class="num" type="number" min="1" max="${max}" value="${amt}" data-act="amt" aria-label="Troops for each node">${[10, 25, 50].filter((n) => n < max).map((n) => `<button class="btn" data-act="setamt" data-n="${n}">${n}</button>`).join("")}</div>` : ""}
      <div class="row">${acts}</div>
      <div class="row">${quick}${g.length ? btn("Clear selection", "#fff", "groupclear") : ""}</div>
    </section>`;
  }

  function selPanel(s, v, A) {
    if (groupOn()) return groupPanel(s, v);
    const sel = ui.pick, has = sel != null;
    if (!has) return `<section class="hud pad"><div class="row sb"><div><p class="k slash">Selected node</p><h3 class="h">Tap a node on the map</h3></div>${A ? multiBtn() : ""}</div>${A ? "" : msgLine()}</section>`;
    const { fn, fc, colOf, need, toFall, ally, neut, touching, border, heals, orderAt } = v;
    const own = s.own[sel], fronts = W.frontsFor(s, sel), color = own === "f" ? colOf(sel) : OURS;
    const siege = s.atk[sel] > 0 ? `${fn(s.af[sel])} is attacking it with ${s.atk[sel]} troops. The fight is rolled every hour${s.bat[sel]?.hours ? ` (${s.bat[sel].hours}h so far)` : ""}.` : "";
    const status = s.atk[sel] > 0 ? "Under attack" : toFall(sel) != null ? `Falls in ${toFall(sel)}h` : heals(sel) && s.hp[sel] < 100 ? `Healing ${W.REGEN}/h` : touching(sel) || border(sel) ? "On the front" : "Quiet";
    const hint = A
      ? (ui.edit ? "Edit board is on: the buttons below change this node directly."
        : own === "u" ? (fronts.length ? `Open to ${fronts.map(fn).join(", ")}${ADJ[sel].some((j) => s.own[j] === "f") ? "" : " from the map edge"}. Troops you move here wear it down ${W.DRAIN} HP/h each.` : "Behind player lines. Take a node next to it first, or come in from the outer edge.")
          : ally(sel) ? `Allied with the players: they can send troops to help hold it.${siege ? ` ${siege}` : ""}`
          : neut(sel) ? `Neutral: it doesn't attack anyone. Players${fronts.length > 1 ? `, and ${fronts.slice(1).map(fn).join(", ")} from next door,` : ""} can take it.${siege ? ` ${siege}` : ""}`
          : `Players need ${need(sel)} troops to take it. Troops here soak up their hits${heals(sel) ? ` and heal it ${W.REGEN} HP/h` : ""}.${siege ? ` ${siege}` : fronts.length > 1 ? ` ${fronts.slice(1).map(fn).join(", ")} can attack it from next door.` : ""}`)
      : own === "u" ? (s.them[sel] ? "Send troops to knock theirs off; the rest repair it." : s.hp[sel] < 100 ? "Send troops to repair it." : border(sel) ? "Ours, on the front line." : "Ours, safe behind our lines.")
        : ally(sel) ? (s.atk[sel] ? `${fn(s.af[sel])} is attacking our ally here with ${s.atk[sel]} troops. Send troops to knock them back; the rest repair it.` : s.hp[sel] < 100 ? "Our ally's node is hurt. Send troops to repair it." : `${fn(s.of[sel])}'s ground. They fight on our side, so enemy nodes next to it can be attacked.`)
        : neut(sel) && !s.atk[sel] ? `${fn(s.of[sel])} stays out of the fighting. ${touching(sel) ? `Send ${need(sel)} troops to take it.` : "Take a node next to it first to reach it."}`
        : W.shielded(s, sel) ? `${fn(s.of[sel])} is shielded: it can't be attacked right now.` : s.atk[sel] > 0 ? `Two enemy fronts are fighting over it.${touching(sel) ? ` Send ${need(sel)} troops to take it while they're busy.` : ""}` : touching(sel) ? `Send ${need(sel)} troops to take it. Yours push theirs off first, then hit for ${f1(W.hitOn(s, sel))} HP each.` : "Behind enemy lines. Take a node next to it first.";
    const canSend = W.canSend(s, sel);
    // a player signed in from Discord sends from here, up to the pool CCN says is free
    const P1 = !A && signedIn() && canSend, pool = s.troops;
    const max = s.war !== "on" || s.paused ? 0 : A ? (ui.edit ? 0 : Math.max(0, ...fronts.map((f) => W.spare(s, f)), s.them[sel] || 0)) : P1 ? Math.min(9999, pool, Math.max(1, v.needTo(sel))) : canSend ? Math.max(s.troops, need(sel)) : 0;
    const amt = Math.max(1, Math.min(ui.amt, max || 1));
    const hpC = s.hp[sel] < 40 ? RED : s.hp[sel] < 75 ? EDIT : OURS;
    const btn = (label, c, act, extra = "") => `<button class="btn" style="--c:${c};border-color:${c};color:${c}" data-act="${act}"${extra}><span>${label}</span></button>`;
    let acts = "";
    if (A && ui.edit) {
      acts = (own === "u" ? "" : btn("Make it players'", OURS, "own", ' data-f=""'))
        + v.FR.filter((f) => !(own === "f" && s.of[sel] === f.id)).map((f) => btn(`Give to ${esc(f.name)}`, f.color, "own", ` data-f="${esc(f.id)}"`)).join("")
        + btn("HP −25", EDIT, "hp", ' data-n="-25"') + btn("HP +25", EDIT, "hp", ' data-n="25"') + btn("Troops −10", EDIT, "troops", ' data-n="-10"') + btn("Troops +10", EDIT, "troops", ' data-n="10"');
    } else if (A && max) {
      const verb = (f) => (own === "f" && f !== s.of[sel] ? "attack" : "move");
      const cap = (c) => `<span data-amt data-cap="${c}">${Math.min(amt, c)}</span>`;
      acts = fronts.map((f, _, all) => btn(`${all.length > 1 ? `${esc(fn(f))}: ${verb(f)}` : verb(f) === "attack" ? "Attack with" : "Move"} ${cap(W.spare(s, f))}${all.length > 1 || verb(f) === "attack" ? "" : " here"}`, all.length > 1 ? fc(f) : RED, "place", ` data-f="${esc(f)}"`)
          + btn(`+ Ready ${all.length > 1 ? `${esc(fn(f))} ` : ""}${cap(W.spare(s, f))}`, all.length > 1 ? fc(f) : RED, "readyplace", ` data-f="${esc(f)}"`)).join("")
        + (s.them[sel] ? btn(`Pull ${cap(s.them[sel])} off`, RED, "pull") + btn(`+ Ready pull ${cap(s.them[sel])}`, RED, "readypull") : "")
        + (s.atk[sel] ? btn(`Call off ${esc(fn(s.af[sel]))}'s attack`, fc(s.af[sel]), "pullatk", ` data-f="${esc(s.af[sel])}"`) : "");
    } else if (P1) {
      acts = max ? btn(`Send <span data-amt>${amt}</span> troops`, OURS, "psend") + (ui.player.wait ? `<span class="k">You can send again in ${ui.player.wait}s.</span>` : "") : `<span class="k">The pool is empty. Buy troops below, or earn them in the Discord.</span>`;
    } else if (!A && canSend && max) {
      acts = DISCORD_URL ? `<a class="btn solid" style="--c:${OURS}" href="${esc(DISCORD_URL)}" target="_blank" rel="noopener"><span>Send from Discord</span></a>` : "";
    }
    if (A && s.war === "on") acts += btn(orderAt(sel) ? "Take off major order" : own === "f" && !ally(sel) ? "Add to major order: take" : "Add to major order: hold", "#fff", "order");
    const picker = (A || P1) && max ? `<div class="row fw-amt" style="--c:${A ? RED : OURS}"><span class="k">Troops</span><input type="range" min="1" max="${max}" step="1" value="${amt}" data-act="amt" aria-label="How many troops"><input class="num" type="number" min="1" max="${max}" value="${amt}" data-act="amt" aria-label="How many troops"><span class="k">${A ? `of ${max}` : `needs ${v.needTo(sel)} · pool ${pool}`}</span>${[10, 50, 100].filter((n) => n < max).map((n) => `<button class="btn" data-act="setamt" data-n="${n}">${n}</button>`).join("")}${!A ? `<button class="btn" data-act="setamt" data-n="${Math.min(need(sel), max)}">Enough</button>` : `<button class="btn" data-act="setamt" data-n="${max}">All</button>`}</div>` : "";
    return `<section class="hud pad fw-sel" style="--hl:${color}">
      <div class="row sb"><div><p class="k slash">Selected node</p><h3 class="h">${esc(N[sel].name)}</h3></div><div class="row"><span class="tag" style="color:${color}">${W.shielded(s, sel) ? shieldIcon("fw-shield-ico sm") : ""}${own === "f" ? esc(fn(s.of[sel])) + (ally(sel) ? SIDE.friend.tag : neut(sel) ? SIDE.neutral.tag : "") : A ? "Players" : "Ours"}</span>${A ? multiBtn() : ""}</div></div>
      <div class="stats"><div class="stat"><p class="k">Health</p><p class="v">${Math.ceil(s.hp[sel])}</p><div class="seg thin" style="--c:${hpC}"><i style="width:${s.hp[sel]}%"></i></div></div>
        ${ally(sel) ? `<div class="stat"><p class="k">Attackers</p><p class="v" style="color:${s.atk[sel] ? fc(s.af[sel]) : "#5d6b65"}">${s.atk[sel]}</p></div>` : `<div class="stat"><p class="k">Enemy troops</p><p class="v" style="color:${s.them[sel] ? fc(s.tf[sel]) : "#5d6b65"}">${s.them[sel]}</p></div>`}
        <div class="stat"><p class="k">Status</p><p class="v sm">${status}</p></div>
        <div class="stat"><p class="k">Major order</p><p class="v sm">${orderAt(sel) ? (orderAt(sel).kind === "take" ? "Take" : "Hold") : "—"}</p></div></div>
      <p class="fw-hint">${esc(hint)}</p>${A ? "" : msgLine()}${picker}<div class="row">${acts}</div>
      ${!A && canSend && !P1 ? `<p class="k">In the Discord, type /war, press Send troops and pick ${esc(N[sel].name)} from the list, or press Open the map signed in to send from here. It shows up here a few minutes later. The pool has ${s.troops} troops${s.troops < need(sel) && s.own[sel] === "f" && !ally(sel) ? `; taking it needs ${need(sel)}` : ""}.</p>` : ""}
    </section>`;
  }

  function logPanel(s) {
    const color = (k) => (k === "win" ? OURS : k === "loss" || k === "alert" ? "#ff8a8a" : k === "admin" ? EDIT : "#c9d2ce");
    const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return `<section class="hud pad fw-log"><p class="k slash">War log</p>${s.feed.slice(0, 12).map((f) => `<p style="color:${color(f.kind)}"><span>${when(f.at)}</span>${esc(f.text)}</p>`).join("")}
      ${ui.admin && s.rejected.length ? `<details><summary class="k">Refused moves (${s.rejected.length})</summary>${s.rejected.map((r) => `<p><span>${when(r.at)}</span>${esc(r.move)}: ${esc(r.why)}</p>`).join("")}</details>` : ""}</section>`;
  }

  function adminFooter() {
    if (ui.isAdmin && ui.play && me()) return `<p class="k fw-foot">Playing as a player. <button class="link" data-act="play">Back to admin</button></p>`;
    if (ui.admin) return `<p class="k fw-foot">Signed in as admin (${esc(ui.adminName || ui.login)}).${me() ? ` <button class="link" data-act="play">Play as a player</button>` : ""} <button class="link" data-act="signout">Sign out</button></p>`;
    if (!ui.signing) return `<p class="k fw-foot"><button class="link" data-act="signin">Admin</button></p>${!key() && ui.msg && !ui.pick ? msgLine() : ""}`;
    if (!ui.useKey) return `<section class="hud pad fw-sign"><p class="k slash">Admin sign-in</p>
      <div class="row"><input class="txt" id="fw-pw" type="password" autocomplete="current-password" placeholder="Admin password" aria-label="Admin password"><button class="btn solid" data-act="pwsign">Sign in</button><button class="btn" data-act="cancelsign">Cancel</button></div>
      <p class="k"><button class="link" data-act="usekey">Use a GitHub key instead</button></p>${msgLine()}</section>`;
    return `<section class="hud pad fw-sign"><p class="k slash">Admin sign-in</p>
      <p>Paste a GitHub fine-grained key for ${ADMIN}: repository <b>${REPO}</b> only, permission <b>Issues: read and write</b>. It stays in this browser and is only sent to GitHub.</p>
      <div class="row"><input class="txt" id="fw-key" type="password" autocomplete="off" placeholder="github_pat_…" aria-label="GitHub key"><button class="btn solid" data-act="savekey">Sign in</button><button class="btn" data-act="cancelsign">Cancel</button></div>
      <p class="k"><button class="link" data-act="usekey">Use a password instead</button></p>${msgLine()}</section>`;
  }

  // ---- replay ----
  function stopPlay() { clearInterval(playing); playing = 0; }
  function togglePlay(s) {
    if (playing) { stopPlay(); return render(); }
    if (!s) return;
    ui.rewind = s.started; ui.front = null;
    playing = setInterval(() => {
      ui.rewind += 3600000;
      if (ui.rewind >= Date.now()) { stopPlay(); ui.rewind = null; }
      render();
    }, 350);
    render();
  }
  // the readied moves (and an optional war log line) as one "later" move
  async function schedule(s) {
    if (!ui.admin || ui.busy) return;
    const when = Date.parse(box.querySelector("#fw-when")?.value ?? ""), text = (box.querySelector("#fw-say")?.value ?? "").trim();
    if (!(when > Date.now())) return say("Pick a time in the future.");
    const moves = ui.plan.map((p) => (p.type === "place" ? ["place", { node: p.node, front: p.front, n: p.n }] : ["pull", { node: p.node, n: p.n }]));
    if (text) moves.push(["say", { text }]);
    if (!moves.length) return say("Ready some moves, or write a war log line, first.");
    const id = Math.random().toString(36).slice(2, 10), d = { id, at: new Date(when).toISOString(), moves, label: `${moves.length} move${moves.length > 1 ? "s" : ""}` };
    const test = structuredClone(s), why = W.apply(test, ["later", new Date().toISOString(), d]);
    if (why) return say(why);
    const c = await post(["later", d]);
    if (c) { setPending([...pending(), ["later", c.created_at, d]]); setPlan([]); say(`Scheduled for ${new Date(when).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}. Nobody sees it coming until then.`, true); }
  }
  // ---- input ----
  function pickNode(i) {
    ui.msg = ""; ui.front = null; // the node's panel takes the front's place
    if (!groupOn()) { ui.pick = i; return; }
    ui.group = ui.group.includes(i) ? ui.group.filter((x) => x !== i) : [...ui.group, i];
  }
  // one front per node: a node another front has readied (or already sits on) is skipped
  const canGroupPlace = (s, i, f) => W.frontsFor(s, i).includes(f) && !ui.plan.some((p) => p.type === "place" && p.node === N[i].name && p.front !== f);
  // ready the same thing on many nodes; each one adds to what's readied there, within what the bank or node has
  function readyMany(type, f, each, nodes, s) {
    let plan = [...ui.plan], done = 0, short = 0;
    for (const i of nodes) {
      const node = N[i].name, cur = plan.find((p) => p.type === type && p.node === node && p.front === f), here = cur?.n ?? 0;
      const room = type === "place" ? W.spare(s, f) - plan.filter((p) => p.type === "place" && p.front === f).reduce((x, p) => x + p.n, 0) : s.them[i] - here;
      const n = Math.min(each, room);
      if (n < 1) { short++; continue; }
      if (n < each) short++;
      plan = cur ? plan.map((p) => (p === cur ? { ...p, n: here + n } : p)) : [...plan, type === "place" ? { type, node, front: f, n } : { type, node, n }];
      done++;
    }
    setPlan(plan);
    say(done ? `Readied on ${done} node${done > 1 ? "s" : ""}.${short ? ` ${short} got less or none: ${type === "place" ? "the bank ran out" : "not that many troops there"}.` : ""} Push them when you're set.` : type === "place" ? "Nothing left in the bank to ready." : "Nothing left to pull there.", done > 0);
  }
  function onClick(e) {
    const t = e.target.closest("[data-act],[data-node]");
    if (!t || !box.contains(t)) return;
    if (t.dataset.node != null && !t.dataset.act) { pickNode(Number(t.dataset.node)); return render(); }
    if (t.matches("input,textarea,details")) return;
    const a = t.dataset.act, f = t.dataset.f, n = Number(t.dataset.n), node = ui.pick != null ? N[ui.pick].name : null;
    const amt = () => Number(box.querySelector('.fw-amt input[type=number]')?.value) || ui.amt;
    const { s } = state();
    switch (a) {
      case "signin": return load().then(() => { ui.signing = true; ui.useKey = !locks.length; ui.msg = ""; render(); });
      case "cancelsign": ui.signing = false; ui.msg = ""; return render();
      case "usekey": ui.useKey = !ui.useKey; ui.msg = ""; return render();
      case "pwsign": {
        const pw = box.querySelector("#fw-pw").value; if (!pw) return;
        say("Checking…", true);
        return load().then(() => unlockKey(pw)).then(async (got) => {
          if (!got) return say(locks.length ? "That password doesn't match." : "No admin passwords have been set up yet.");
          store.set(KEY, got.key); store.set(WHO, got.name); ui.adminName = got.name;
          await checkKey();
          if (ui.admin) { ui.signing = false; ui.msg = ""; } else { store.set(KEY, null); store.set(WHO, null); ui.adminName = null; }
          render();
        });
      }
      case "lock": {
        const name = box.querySelector("#fw-pw-name").value.trim().slice(0, 24), pw = box.querySelector("#fw-pw-new").value;
        if (!name) return say("Give the password a name, like who it's for.");
        if (pw.length < 10) return say("Use at least 10 characters.");
        if (locks.some((l) => l.name.toLowerCase() === name.toLowerCase())) return say(`There's already a password called ${name}. Remove it first.`);
        say("Locking…", true);
        return lockKey(pw, key()).then((sealed) => post(["lock", { id: crypto.getRandomValues(new Uint32Array(2)).join(""), name, ...sealed }], `Password for ${name} saved. It works in a few minutes.`));
      }
      case "unlock": { const l = locks.find((x) => x.id === t.dataset.id); if (!l || !confirm(`Remove ${l.name}'s password?`)) return; return post(["unlock", { id: l.id }], `${l.name}'s password removed. It stops working in a few minutes.`); }
      case "savekey": { const k = box.querySelector("#fw-key").value.trim(); if (!k) return; store.set(KEY, k); ui.msg = "Checking…"; render(); return checkKey().then(() => { if (ui.admin) { ui.signing = false; ui.msg = ""; } else store.set(KEY, null); render(); }); }
      case "play": ui.play = !ui.play; store.set(PLAY, ui.play ? "1" : null); ui.edit = false; ui.multi = false; ui.group = []; ui.msg = ""; return render();
      case "signout": store.set(KEY, null); store.set(WHO, null); ui.adminName = null; ui.admin = false; ui.login = null; ui.edit = false; ui.msg = ""; return render();
      case "multi": ui.multi = !ui.multi; if (ui.multi) { ui.group = ui.pick != null ? [ui.pick] : []; ui.pick = null; } else { ui.pick = ui.group.at(-1) ?? null; ui.group = []; } ui.msg = ""; return render();
      case "groupclear": ui.group = []; ui.msg = ""; return render();
      case "groupall": ui.group = N.map((_, i) => i).filter((i) => s.own[i] === "u" && W.frontsFor(s, i).includes(f)); ui.msg = ""; return render();
      case "groupplace": return readyMany("place", f, amt(), ui.group.filter((i) => canGroupPlace(s, i, f)), s);
      case "grouppull": return readyMany("pull", undefined, amt(), ui.group.filter((i) => s.them[i] > 0), s);
      case "frontinfo": ui.front = f; ui.msg = ""; return render();
      case "frontclose": ui.front = null; return render();
      case "replay": return togglePlay(s);
      case "live": stopPlay(); ui.rewind = null; return render();
      case "persona": return move("front", { id: f, ...PERSONAS[t.dataset.v] });
      case "pilot": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, auto: { ...fr.auto, ...PILOTS[t.dataset.v], on: true } }); }
      case "autoon": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, auto: { ...fr.auto, on: !fr.auto.on } }, fr.auto.on ? null : `Put ${fr.name} on auto-pilot? ${autoText(s, { ...fr, auto: { ...fr.auto, on: true } })}`); }
      case "autotarget": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, auto: { ...fr.auto, target: t.dataset.v } }); }
      case "autofronts": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, auto: { ...fr.auto, fronts: !fr.auto.fronts } }); }
      case "unschedule": return move("cancel", { id: t.dataset.id }, "Cancel this scheduled move?");
      case "schedule": return schedule(s);
      case "doze": return dozeStart();
      case "help": ui.help = !ui.help; render(); if (!ui.help) box.querySelector(".fw-help-btn")?.focus(); return;
      case "level": ui.level = t.dataset.v; return render();
      case "start": return move("start", { level: ui.level, fronts: s?.fronts ?? undefined }, s ? "Start a new war? The board is cleared for everyone." : null);
      case "end": return move("end", {}, "End the war for everyone?");
      case "pause": case "resume": case "clearorders": return move(a);
      case "edit": ui.edit = !ui.edit; ui.msg = ""; return render();
      case "pool": return move("pool", { n });
      case "bank": return move("bank", { front: f, n });
      case "addfront": {
        const used = s.fronts.map((x) => x.color), color = W.PALETTE.find((c) => !used.includes(c)) || W.PALETTE[s.fronts.length % 8];
        const dirs = s.fronts.filter((x) => x.on).map((x) => x.dir).sort((x, y) => x - y);
        let dir = 0, best = -1; dirs.forEach((d, k) => { const gap = (k + 1 < dirs.length ? dirs[k + 1] : dirs[0] + 360) - d; if (gap > best) { best = gap; dir = (Math.round(((d + gap / 2) % 360) / 5) * 5) % 360; } });
        let k = s.fronts.length + 1; while (s.fronts.some((x) => x.name === `Front ${k}` || x.id === `f${k}`)) k++;
        return move("front", { id: `f${k}`, name: `Front ${k}`, color, dir, span: 90 });
      }
      case "side": {
        const fr = s.fronts.find((x) => x.id === f), to = t.dataset.v;
        if (!SIDE[to] || sideOf(fr) === to) return;
        return move("front", { id: f, side: to }, {
          enemy: `Turn ${fr.name} against the players? Its nodes become enemy ground and it can attack them.`,
          friend: `Make ${fr.name} an ally? Its troops on players' nodes go back to its bank, and it will only attack enemy fronts.`,
          neutral: `Make ${fr.name} neutral? Its troops on players' nodes go back to its bank, it calls off its attacks, and it won't attack anyone. Anyone can take its nodes.`
        }[to]);
      }
      case "shield": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, shield: !fr.shield }, fr.shield ? null : `Shield ${fr.name}? Players won't be able to attack its nodes until you turn it off.`); }
      case "toggle": { const fr = s.fronts.find((x) => x.id === f); return move("front", { id: f, on: !fr.on }, fr.on ? `Turn ${fr.name} off? Its nodes go back to the players and its troops leave the map.` : null); }
      case "unfront": { const fr = s.fronts.find((x) => x.id === f); return move("unfront", { id: f }, `Remove ${fr.name} for good?`); }
      case "color": return move("front", { id: f, color: t.dataset.v });
      case "setamt": ui.amt = n; return render();
      case "psend": return node && playerAct("send", { node, n: amt() });
      case "csend": {
        const inp = box.querySelector('#fw-card [data-card="amt"]');
        const k = Math.max(1, Math.min(Number(inp?.max) || 1, Math.round(Number(inp?.value)) || 1));
        ui.camt = null;
        return node && playerAct("send", { node, n: k });
      }
      case "cardclose": ui.pick = null; ui.msg = ""; return render();
      case "pbuy": { const k = t.dataset.k; return playerAct("buy", { token: k, amount: Math.max(1, Math.round(Number(box.querySelector(`#fw-buy-${k}`)?.value) || 1)) }); }
      case "psignout": { const wasD = Boolean(dsess()); store.set(ME, null); store.set(DSESS, null); ui.player = null; ui.playerErr = ""; ui.council = false; return say(wasD ? "Signed out here and on Personnel." : "Signed out. Open the map from /war in the Discord to sign in again.", true); }
      case "dlogin": return discordLogin();
      case "zin": return zoomBy(1 / 1.5);
      case "zout": return zoomBy(1.5);
      case "zreset": ui.zoom = null; return applyZoom();
      case "own": return move("own", { node, front: f || null });
      case "hp": return move("hp", { node, hp: Math.min(100, Math.max(1, s.hp[ui.pick] + n)) });
      case "troops": return move("troops", { node, n });
      case "readyplace": {
        const mine = ui.plan.filter((p) => p.type === "place" && p.front === f), others = mine.filter((p) => p.node !== node).reduce((x, p) => x + p.n, 0), here = mine.find((p) => p.node === node)?.n ?? 0;
        const n2 = Math.min(here + amt(), W.spare(s, f) - others);
        if (n2 <= here) return say(`${s.fronts.find((x) => x.id === f)?.name} has nothing left to ready.`);
        ui.msg = ""; return ready({ type: "place", node, front: f, n: n2 });
      }
      case "readypull": {
        const here = ui.plan.find((p) => p.type === "pull" && p.node === node)?.n ?? 0, n2 = Math.min(here + amt(), s.them[ui.pick]);
        if (n2 <= here) return say(`All ${s.them[ui.pick]} troops on ${node} are already readied to pull.`);
        ui.msg = ""; return ready({ type: "pull", node, n: n2 });
      }
      case "planrm": return setPlan(ui.plan.filter((_, k) => k !== Number(t.dataset.k)));
      case "planclear": return setPlan([]);
      case "planplus": case "planminus": return setPlan(ui.plan.map((p, k) => (k === Number(t.dataset.k) ? { ...p, n: Math.max(1, p.n + (a === "planplus" ? 10 : -10)) } : p)));
      case "planpick": ui.front = null; ui.pick = W.nodeOf(ui.plan[Number(t.dataset.k)].node); return render();
      case "push": return push();
      case "place": return move("place", { node, front: f, n: Math.min(amt(), W.spare(s, f)) });
      case "pull": return move("pull", { node, n: Math.min(amt(), s.them[ui.pick]) });
      case "pullatk": return move("pull", { node, front: f, n: s.atk[ui.pick] }, `Call off the attack on ${node}? All ${s.atk[ui.pick]} attackers go back to the bank.`);
      case "order": return move("order", { node });
    }
  }
  function onInput(e) {
    const t = e.target, a = t.dataset.act;
    if (a === "buyamt") ui.buy[t.dataset.k] = Math.max(1, Math.round(Number(t.value)) || 1);
    if (t.dataset.card === "amt") ui.camt = { node: ui.pick, n: Math.max(1, Math.round(Number(t.value)) || 1) };
    if (a === "amt") {
      const n = Math.max(1, Math.min(Number(t.max), Math.round(Number(t.value)) || 1)); ui.amt = n;
      box.querySelectorAll(".fw-amt input").forEach((x) => { if (x !== t) x.value = n; });
      box.querySelectorAll("[data-amt]").forEach((x) => { x.textContent = x.dataset.cap ? Math.min(n, Number(x.dataset.cap)) : n; });
    }
    if (a === "trait" || a === "autoset") { const out = t.parentElement.querySelector("[data-out]"), u = out.dataset.unit; out.textContent = u === "×" ? `×${t.value}` : `${t.value}${u}`; }
    if (a === "rewind") { stopPlay(); const st = state().s; if (!st) return; const h = Number(t.value), max = Number(t.max); ui.rewind = h >= max ? null : st.started + h * 3600000; render(); box.querySelector('[data-act="rewind"]')?.focus(); }
    if (a === "dir" || a === "span") { const out = t.parentElement.querySelector("[data-out]"), dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]; out.textContent = a === "dir" ? `${t.value}° ${dirs[Math.round(t.value / 45) % 8]}` : `${t.value}°`; }
  }
  // sliders, names and the colour wheel send one move when you let go, not one per step
  function onChange(e) {
    const t = e.target, a = t.dataset.act, f = t.dataset.f;
    if (a === "dir" || a === "span") move("front", { id: f, [a]: Number(t.value) });
    if (a === "trait") move("front", { id: f, [t.dataset.k]: Number(t.value) });
    if (a === "autoset") { const fr = state().s.fronts.find((x) => x.id === f); move("front", { id: f, auto: { ...fr.auto, [t.dataset.k]: Number(t.value) } }); }
    if (a === "bio") move("front", { id: f, bio: t.value.trim().slice(0, 600) });
    if (a === "rename") move("front", { id: f, name: t.value.trim().slice(0, 28) || "Unnamed front" });
    if (a === "color" && t.type === "color" && /^#[0-9a-f]{6}$/i.test(t.value)) move("front", { id: f, color: t.value.toLowerCase() });
  }
  function onKey(e) {
    if (e.target.dataset?.act === "frontinfo" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); ui.front = e.target.dataset.f; return render(); }
    const g = e.target.closest?.("[data-node]");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickNode(Number(g.dataset.node)); render(); box.querySelector(`[data-node="${ui.pick}"]`)?.focus({ preventScroll: true }); }
  }
  function onToggle(e) { if (e.target.matches?.('details[data-act="fronts"]')) ui.fronts = e.target.open; if (e.target.matches?.('details[data-act="pwbox"]')) ui.pw = e.target.open; if (e.target.matches?.('details[data-act="more"]')) ui.more[e.target.dataset.f] = e.target.open; if (e.target.matches?.('details[data-act="fine"]')) ui.fine[e.target.dataset.f] = e.target.open; }

  async function show(el, nodeName) {
    // #war/signin/<code>: a link from /war. Keep the pass, then take it out of the address bar and history.
    if (nodeName?.startsWith("signin/")) {
      const ok = signIn(nodeName.slice(7));
      history.replaceState(null, "", location.pathname + location.search + "#war");
      nodeName = null;
      ui.msg = ok ? "" : "That sign-in link didn't work or has run out. Get a new one from /war in the Discord.";
      ui.msgOk = false;
    }
    if (nodeName) { const i = W.nodeOf(nodeName); if (i != null) ui.pick = i; }
    if (box !== el) {
      box = el;
      el.addEventListener("click", onClick); wireZoom();
      el.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") { const g = e.target.closest?.(".fw-map [data-node]"); if (g) hoverCard(Number(g.dataset.node)); } });
      el.addEventListener("pointerout", (e) => { const g = e.target.closest?.(".fw-map [data-node]"); if (g && !g.contains(e.relatedTarget)) hoverCard(null); });
      addEventListener("resize", placeCards); el.addEventListener("input", onInput); el.addEventListener("change", onChange); el.addEventListener("keydown", onKey); el.addEventListener("toggle", onToggle, true);
    }
    if (key() && ui.login == null) { ui.adminName = store.get(WHO); await checkKey(); }
    await Promise.all([load(), refreshMe(true)]);
    render();
    clearInterval(timer);
    // the clock runs here; new moves from GitHub are fetched every minute while the tab is open
    let n = 0;
    timer = setInterval(async () => {
      if (!/^#war(\/.*)?$/.test(location.hash) || document.hidden) return;
      if (++n % 2 === 0 || pending().length) await load();
      await refreshMe(); // at most once a minute: the free pool, the cooldown and new moves
      if (!box.contains(document.activeElement) || document.activeElement === document.body) render();
    }, 30000);
  }
  window.FrontWarUI = { show };
})();
