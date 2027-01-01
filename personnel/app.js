// Personnel: the roster, members' files, the intake form and your own file. Signed in with Discord
// (OAuth implicit grant, scope identify): the token goes to Core Systems once, sealed, and Core Systems
// answers with its own pass, kept here until it runs out. Which lines of a file you see is decided by
// Core Systems from your Discord roles, never by this page.
import config from "./config.js";
import { scheduleViews } from "./schedule.js";
import { warViews } from "./war.js";
import { chatViews } from "./messages.js";
import { councilViews, viewingAs } from "./council.js?v=6";
import { documentViews } from "./documents.js?v=2";
import { mailbox, MailboxError } from "./mailbox.js?v=3";
import { retina } from "./retina.js?v=2";

const SESSION = "pw-session", FORM = "pw-form", STATE = "pw-oauth-state";
let stage = document.getElementById("view"); // the part of the page a view draws in: a new one each time (freshStage)
const tabs = document.getElementById("tabs"), who = document.getElementById("who");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ready = () => Boolean(config.clientId && config.webhook && config.siteKey);
let mb = null;

// Core Systems keeps the mailbox's current address in hook.json, next to this page: if the webhook is ever
// deleted, it makes a new one and commits the new address there. config.js has the first one, as a fallback.
async function liveHook() {
  try {
    const r = await fetch(`hook.json?t=${Date.now()}`, { cache: "no-store" });
    const j = r.ok ? await r.json() : null;
    return /^\d{15,25}\/[\w-]{20,}$/.test(j?.webhook ?? "") ? j.webhook : null;
  } catch { return null; }
}

// ---------- session ----------
// Requests that only read: the Council's "view as" goes along with these (council.js).
const READS = new Set(["me", "form", "intake", "profile", "roster", "dossier", "avail", "avail.group", "warnames", "docs", "doc", "doc.file", "scan"]);
const PUBLIC = new Set(["login", "docs", "doc", "doc.file"]); // Level 0 documents open without signing in
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const meNow = () => (viewingAs()?.me ?? session()?.me);
const session = () => { const s = read(SESSION); return s && s.exp > Date.now() ? s : null; };
const setSession = (s) => (s ? localStorage.setItem(SESSION, JSON.stringify(s)) : (localStorage.removeItem(SESSION), localStorage.removeItem(FORM)));

async function ask(op, extra = {}, file = null, how = {}) { // file: bytes to go along (a picture); how: see mailbox.js
  const s = session();
  if (!s && !PUBLIC.has(op)) throw new MailboxError("Your sign-in has run out. Log in with Discord again.", 401);
  if (/^(intake|avail|profile)\./.test(op) && op !== "avail.group") meAt = 0; // what's left to do may have changed
  const v = viewingAs();
  const req = { op, ...(s ? { pass: s.pass } : {}), ...(v && READS.has(op) && !("as" in extra) ? { as: v.as } : {}), ...extra };
  const used = config.webhook;
  try {
    try {
      const r = await mb.ask(req, file, how);
      setLight("on");
      return r;
    } catch (e) {
      lightFrom(e);
      // the webhook is gone: Core Systems will have made a new one and published it. Pick it up and try once more.
      // (Requests made together all fail together; the first to get here switches, the rest just retry.)
      if (e.status !== 503) throw e;
      const h = await liveHook();
      if (!h || h === used) throw new MailboxError("Core Systems is setting up a new mailbox. Try again in a few minutes.", 503);
      if (h !== config.webhook) { config.webhook = h; mb = mailbox(config); }
      const r = await mb.ask(req, file, how);
      setLight("on");
      return r;
    }
  } catch (e) {
    if (e.status === 401) { setSession(null); render(); }
    throw e;
  }
}

const RETURN = "pw-return"; // set by the War map (board/war/front-ui.js) before sending you here to log in
const WANT = "pw-want"; // the page a link was for, to open once signed in
const PAGE = /^#(roster|me|messages|schedule(\/mine)?|war|intake|profile|council|documents(\/(\d{1,9}|new|edit-\d{1,9}))?|(file|edit)\/\d{15,25})$/;
const HOME = document.documentElement.dataset.home ? `#${document.documentElement.dataset.home}` : ""; // documents.html opens on Documents
function login() {
  // Discord only sends people back to Personnel's own address, so documents.html logs in there and is returned to
  if (HOME) sessionStorage.setItem(RETURN, location.pathname + (PAGE.test(location.hash) ? location.hash : HOME));
  if (PAGE.test(location.hash)) sessionStorage.setItem(WANT, location.hash); else sessionStorage.removeItem(WANT);
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(STATE, state);
  const redirect = HOME ? new URL("./", location.href).href : location.origin + location.pathname;
  location.href = `${config.authorizeUrl ?? "https://discord.com/oauth2/authorize"}?${new URLSearchParams({ client_id: config.clientId, response_type: "token", redirect_uri: redirect, scope: "identify", state, prompt: "none" })}`;
}

// Back from Discord: #access_token=...&state=... The token is used once and never stored.
async function finishLogin() {
  const p = new URLSearchParams(location.hash.slice(1));
  const token = p.get("access_token"), error = p.get("error");
  if (!token && !error) return false;
  const want = sessionStorage.getItem(STATE);
  sessionStorage.removeItem(STATE);
  const page = sessionStorage.getItem(WANT);
  sessionStorage.removeItem(WANT);
  history.replaceState(null, "", location.pathname + location.search + (page ?? ""));
  // didn't work: the sign-in button again, and why
  const no = (why) => { render(); say(stage.querySelector(".panel") ?? stage, why, false); return true; };
  if (error) return no("Discord login was cancelled.");
  if (!want || p.get("state") !== want) return no("That login didn't start on this page, so it wasn't used. Try again.");
  stage.innerHTML = `<p class="loading">Checking your login with Core Systems</p>`;
  try {
    const r = await ask("login", { token });
    const exp = JSON.parse(atob(r.pass.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).e;
    sessionStorage.removeItem("pw-as"); // a new login starts as yourself
    setSession({ pass: r.pass, exp, me: r.me });
    // sent here from the War map to log in: back there, signed in (same sign-in for both)
    const back = sessionStorage.getItem(RETURN);
    sessionStorage.removeItem(RETURN);
    if (back && /^\/[\w\/.-]*(\?[\w=&.-]*)?(#[\w\/-]*)?$/.test(back)) { location.href = back; return true; }
    // replaceState, not location.hash: that would draw the page twice
    history.replaceState(null, "", location.pathname + location.search + (page ?? (r.me.canRoster ? "#roster" : "#me")));
  } catch (e) {
    return no(e.message);
  }
  return true;
}

// The form (CCN's intake.json), fetched once per sign-in.
async function form() {
  const f = read(FORM);
  if (f?.steps) return f;
  const r = await ask("form");
  localStorage.setItem(FORM, JSON.stringify(r));
  return r;
}
const fieldsOf = (steps) => new Map(steps.flatMap((s) => s.fields.map((f) => [f.id, f])));
const isAgreement = (s) => Array.isArray(s.articles);
const cleanLabel = (l) => String(l).replace(/ \(optional\)$/, "");

// ---------- bits ----------
function say(where, text, ok) {
  let m = where.querySelector(":scope > .msg");
  if (!m) { m = document.createElement("p"); where.append(m); }
  m.className = `msg ${ok ? "ok" : "bad"}`;
  m.textContent = text;
}
const avatar = (p) => (p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="noav" aria-hidden="true"></div>`);
const tierTag = (p) => `<span class="tier ${esc(p.tier ?? "")}">${esc(p.tierLabel ?? "No clearance")}</span>`;
// Each time a page is opened it gets a fresh box to draw in, and keeps to it. An answer that comes back after
// you've moved on is drawn in the old box, which is gone, instead of over the page you're on now.
const loadingOn = (view) => (what) => (view.innerHTML = `<p class="loading">${esc(what)}</p>`);
const failedOn = (view) => (e) => { view.innerHTML = `<div class="panel"><p>${esc(e.message)}</p><button class="btn" type="button" id="again">Try again</button></div>`; view.querySelector("#again").onclick = render; };

const pagesOn = (view) => ({
  council: councilViews({ ask, esc, say, view, loading: loadingOn(view), failed: failedOn(view), form: () => form(), fieldsOf: (s) => fieldsOf(s),
  control: (...x) => control(...x), valuesOf: (...x) => valuesOf(...x), liveCounts: (x) => liveCounts(x), sendPatch: (...x) => sendPatch(...x),
  isAgreement: (s) => isAgreement(s), cleanLabel: (l) => cleanLabel(l), render: () => render(),
  people: async () => peopleCache ?? (await ask("roster")).people, changed: () => { peopleCache = null; }, groupPanel: (p) => groupPanel(p), groupSwitches: (...x) => groupSwitches(...x) }),
  sched: scheduleViews({ ask, esc, say, view, loading: loadingOn(view), failed: failedOn(view), session: () => session() }),
  warTab: warViews({ ask, esc, view, loading: loadingOn(view), failed: failedOn(view), avatar: (p) => avatar(p), canOpen: () => true }),
  docs: documentViews({ ask, fits: (req) => mb.fits({ ...req, pass: session()?.pass }), esc, say, view, loading: loadingOn(view), failed: failedOn(view), manage: session()?.me.tier === "council" && !viewingAs() }),
  chat: chatViews({ ask, tell: (req, webhook) => mb.tell({ ...req, pass: session()?.pass }, webhook), esc, view, loading: loadingOn(view), failed: failedOn(view), session: () => session(), api: config.api, unread: setUnread })
});
// The number on the Messages tab: from Core Systems with "me", then kept by the Messages page while it's open.
function setUnread(n) {
  const el = document.getElementById("unread");
  el.hidden = !n; el.textContent = n > 99 ? "99+" : n || ""; el.setAttribute("aria-label", n ? `${n} unread` : "");
}
const eyes = retina({ ask: (...x) => ask(...x), say });
let pages = pagesOn(stage);
function freshStage() {
  const el = document.createElement("section");
  el.id = "view"; el.setAttribute("aria-live", "polite");
  stage.replaceWith(el);
  stage = el; pages = pagesOn(el);
}

// ---------- is Core Systems there? ----------
// The light under the title. Any answer at all means it's on; silence means it's off. The Council may be sent a
// line to go with it, and a warning.
const LIGHT = { wait: "Checking Core Systems", on: "Core Systems online", off: "Core Systems isn't answering", unknown: "Can't reach Discord" };
let light = "wait", health = null;
function setLight(to = light) {
  light = to;
  const el = document.getElementById("light"), warn = document.getElementById("warn");
  const h = light === "on" && session()?.me?.tier === "council" && !viewingAs() ? health : null;
  el.className = `light ${light}`;
  el.textContent = LIGHT[light] + (h?.line ? ` · ${h.line}` : "");
  warn.hidden = !h?.warn;
  warn.textContent = h?.warn ?? "";
}
// What a failed request says about it: 504 is no answer, 0 is no way to Discord. An error Core Systems sent is still an answer.
const lightFrom = (e) => { if (e.status === 504) setLight("off"); else if (e.status === 0) setLight("unknown"); else if ([400, 401, 403, 404, 408, 409].includes(e.status)) setLight("on"); };
async function ping() { try { await mb.ask({ op: "status" }); setLight("on"); } catch (e) { lightFrom(e); } }

// ---------- you, kept up to date ----------
// The sign-in lasts 12 hours, but a rank can change meanwhile, or someone can join the server: asked again when
// the page opens, when it's looked at again after a while, and before the to-do card is drawn.
let meAt = 0, todo = null, mePending = null;
const FORMS = /^#(messages|documents\/(new|edit)|intake|profile|council|edit\/|schedule\/mine)/; // pages with typing on them: never redrawn under you
function refreshMe() {
  return (mePending ??= (async () => {
    const s = session();
    if (!s) return;
    const r = await ask("me", { as: undefined }).catch((e) => { meAt = Date.now(); throw e; });
    const now = session();
    if (!now || now.pass !== s.pass) return;
    meAt = Date.now(); todo = r.todo ?? null; health = r.health ?? null;
    const key = (m) => JSON.stringify([m.tier, m.canRoster, m.inServer, m.name, m.avatar, m.intake === "none", m.onFile]);
    const changed = key(now.me) !== key(r.me);
    const hadChat = Boolean(now.chat);
    setSession({ ...now, me: r.me, chat: Boolean(r.chat) });
    if (location.hash !== "#messages") setUnread(r.chat?.unread ?? 0);
    setLight();
    if (!changed && hadChat !== Boolean(r.chat)) chrome(session());
    if (!changed) return;
    if (now.me.inServer === false || !FORMS.test(location.hash)) render(); else chrome(session());
  })().finally(() => { mePending = null; }));
}
const freshen = (after) => { if (!document.hidden && session() && Date.now() - meAt > after) refreshMe().catch(() => {}); };
document.addEventListener("visibilitychange", () => freshen(5 * 60000));
setInterval(() => { if (session()?.me?.tier === "council") freshen(4.5 * 60000); }, 5 * 60000);

// The card on your own file: what's left for you to do, and the orders in force.
async function ordersNow() {
  const r = await fetch("../board/data/board.json", { cache: "no-cache" });
  if (!r.ok) return [];
  return (await r.json()).issues.filter((i) => /^\s*order\s*:/i.test(i.title)).map((i) => ({
    title: i.title.replace(/^\s*order\s*:\s*/i, ""), status: i.body?.match(/<!-- status: (\w+) -->/)?.[1] ?? "active",
    due: i.body?.match(/<!-- due: (\d{4}-\d\d-\d\d(?:T\d\d:\d\dZ)?) -->/)?.[1] ?? null
  })).map((o) => ({ ...o, at: o.due && new Date(o.due.length > 10 ? o.due : `${o.due}T23:59:59`) }))
    .filter((o) => o.status === "active" && !(o.at && o.at <= new Date()));
}
async function todoCard(box) {
  const [, orders] = await Promise.all([Date.now() - meAt > 60000 ? refreshMe().catch(() => {}) : null, ordersNow().catch(() => [])]);
  const me = session()?.me;
  if (!me) return;
  const t = todo ?? { intake: me.intake, left: [], avail: null };
  const things = [];
  const again = me.onFile ? "new intake" : "intake";
  if (t.intake === "none") things.push(["#intake", "Fill in your intake", "It saves as you go, so you can stop and come back."]);
  if (t.intake === "draft") things.push(["#intake", `Finish your ${again}`, t.left.length ? `Still to do: ${t.left.join(", ")}.` : "You started it but haven't handed it in."]);
  if (t.intake === "ready") things.push(["#intake", `Hand in your ${again}`, "Everything's filled in, but the Council doesn't have it until you hand it in."]);
  if (t.avail === false) things.push(["#schedule/mine", "Set when you're free", "So ops land at times you can make."]);
  const when = (o) => (o.due.length > 10 ? o.at.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : o.at.toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  box.innerHTML = `<div class="panel todo"><h2>What's left to do</h2>
    ${things.length ? `<ul class="todos">${things.map(([href, title, text]) => `<li><a href="${href}">${esc(title)}</a><span class="note small">${esc(text)}</span></li>`).join("")}</ul>` : `<p class="note">Nothing. You're all set.</p>`}
    ${orders.length ? `<h3>Current orders</h3><ul class="todos">${orders.map((o) => `<li><a href="../board/war.html">${esc(o.title)}</a>${o.due ? `<span class="note small">Due ${esc(when(o))}</span>` : ""}</li>`).join("")}</ul>` : ""}</div>`;
}

// ---------- views ----------
function signedOutView() {
  const view = stage;
  if (!ready()) {
    view.innerHTML = `<div class="panel"><h2>Not connected yet</h2><p class="note">This page isn't hooked up to Core Systems yet (personnel/config.js).</p></div>`;
    return;
  }
  view.innerHTML = `<div class="panel">
    <h2>Sign in</h2>
    <p>Personnel files are for members of the Outer Heaven Discord. Sign in with Discord and Core Systems shows you what your clearance lets you see.</p>
    <p class="note small">Discord only tells Core Systems who you are (the "identify" permission). Everything between this page and Core Systems is encrypted; your sign-in lasts 12 hours on this device.</p>
    <div class="row"><button class="btn main" type="button" id="go">Log in with Discord</button></div>
  </div>`;
  view.querySelector("#go").onclick = login;
  if (mb && light === "wait") ping();
}

// The shared family groups someone is in, as the Council set them. Core Systems only
// sends the ones you may see: the Council sees all, others only a group they share. (No list at all: Core Systems doesn't have them yet.)
const GROUPS = { steam: "Steam Family", youtube: "YouTube Family" };
const groupTags = (p) => (p.groups ?? []).filter((g) => GROUPS[g]).map((g) => `<span class="fam ${g}">${GROUPS[g]}</span>`).join("");

async function rosterView() {
  const view = stage, loading = loadingOn(view), failed = failedOn(view);
  loading("Opening the roster");
  let r;
  try { r = await ask("roster"); } catch (e) { return failed(e); }
  const people = r.people;
  if (!viewingAs() && session()?.me.tier === "council") gotPeople(people); // the View as list is the same one
  view.innerHTML = `<h2>Roster <span class="note small">${people.length}</span></h2>
    ${r.canAdd ? `<details class="panel newfile"><summary>+ New file for someone not on Discord</summary><form novalidate>
      <label class="f"><span>Their name</span><input type="text" name="name" maxlength="80" autocomplete="off"></label>
      <label class="tick"><input type="checkbox" name="hidden" checked> Hide it: only the Council sees it</label>
      <div class="row"><button class="btn main" type="submit">Make the file</button></div></form></details>` : ""}
    <input type="search" class="filter" placeholder="Find a name, callsign or operative" aria-label="Filter the roster">
    <div id="groups"></div>`;
  const groups = view.querySelector("#groups");
  const add = view.querySelector(".newfile form");
  if (add) add.onsubmit = async (e) => {
    e.preventDefault();
    const name = add.elements.name.value.trim(), btn = add.querySelector("[type=submit]");
    if (!name) return say(add, "Give them a name.", false);
    btn.disabled = true;
    try { const x = await ask("council.guest.add", { name, hidden: add.elements.hidden.checked }); peopleCache = null; location.hash = `#edit/${x.id}`; }
    catch (err) { btn.disabled = false; say(add, err.message, false); }
  };
  const draw = (q) => {
    const want = q.trim().toLowerCase();
    const shown = people.filter((p) => !want || [p.name, p.callName, p.callsign, p.operative].some((x) => String(x ?? "").toLowerCase().includes(want)));
    const byTier = new Map();
    for (const p of shown) byTier.set(p.tierLabel, [...(byTier.get(p.tierLabel) ?? []), p]);
    groups.innerHTML = [...byTier].map(([label, list]) => `<h3>${esc(label)} · ${list.length}</h3><div class="grid">${list.map((p) => `
      <a class="card${p.onFile ? "" : " unfiled"}" href="#file/${esc(p.id)}">${avatar(p)}<div class="t">
        <b>${esc(p.callsign || p.callName || p.name)}</b>
        <span>${esc(p.name)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ""}</span>
        <span>${p.hidden ? "Hidden · " : ""}${p.tester ? "Tester · " : ""}${p.operative ? `Operative: ${esc(p.operative)}` : p.onFile ? "On file" : "No intake on file"}</span>${groupTags(p) ? `
        <span class="fams">${groupTags(p)}</span>` : ""}
      </div></a>`).join("")}</div>`).join("") || `<p class="note">No one matches.</p>`;
  };
  view.querySelector(".filter").oninput = (e) => draw(e.target.value);
  draw("");
}

async function fileView(id) {
  const me = meNow(), council = session().me.tier === "council" && !viewingAs();
  const view = stage, loading = loadingOn(view), failed = failedOn(view);
  const { sched, warTab } = pages, mine = id === me.id && !viewingAs();
  loading(id === me.id ? "Opening your file" : "Opening the file");
  let r, f;
  try { [r, f] = await Promise.all([ask("dossier", { id }), form()]); } catch (e) { return failed(e); }
  const p = r.person, a = r.answers;
  const sections = f.steps.filter((s) => !isAgreement(s) && s.id !== "sign" && (!s.showIf || a[s.showIf.field] === s.showIf.equals))
    .map((s) => {
      const rows = s.fields.filter((fd) => fd.id in a && String(a[fd.id]).trim()).map((fd) => `<dt>${esc(cleanLabel(fd.label))}</dt><dd>${esc(a[fd.id])}</dd>`).join("");
      return rows ? `<h3>${esc(s.label)}</h3><dl class="fields">${rows}</dl>` : "";
    }).join("");
  const sign = "legal_name" in a ? `<h3>Signature</h3><dl class="fields"><dt>Full legal name</dt><dd class="locked">${esc(a.legal_name)}</dd></dl>` : "";
  const agreements = r.agreements ? `<h3>Agreements</h3><ul class="agree">${r.agreements.map((x) => `<li>${x.signed ? "✅" : "⬜"} ${esc(x.label)}</li>`).join("")}</ul>` : "";
  // Their character from the Character Creator: only when Core Systems sent one. null is your own file without one yet.
  const character = r.character ? `<h3>Character</h3><div id="character"></div>` : r.character === null && mine ? `<h3>Character</h3><p class="note small"><a href="../creator/">Make one in the Character Creator</a></p>` : "";
  const when = r.submittedAt ? new Date(r.submittedAt.replace(" ", "T") + "Z").toLocaleDateString() : null;
  view.innerHTML = `${mine ? `<div id="todo"></div>` : ""}<div class="panel">
    <div class="file-head">${avatar(p)}<div><h2>${esc(p.callsign || p.callName || p.name)}</h2><div class="row">${tierTag(p)}<span class="fams" id="fams">${groupTags(p)}</span>${r.rules?.sealed ? `<span class="tier sealed">Sealed</span>` : ""}${r.rules?.hidden ? `<span class="tier sealed">Hidden</span>` : ""}<span class="tier" id="testertag"${council && r.rules?.tester ? "" : " hidden"}>Tester</span><span class="note small">${esc(p.name)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ""}</span></div></div></div>
    ${council ? groupPanel(p) : ""}${council && r.canTester ? testerPanel(r.rules?.tester) : ""}${council && r.canModel ? `<div id="modelset"></div>` : ""}
    ${p.guest ? `<p class="note small">Not on Discord yet. The Council made this file.</p>` : r.submittedAt ? `<p class="note small">Intake on file since ${esc(when)}${r.source === "google_form" ? " (copied from the Google Form)" : ""}.</p>` : `<p class="note">No intake on file${id === me.id ? (viewingAs() ? " yet." : me.intake === "none" ? ` yet. <a href="#intake">Start it</a>.` : ` yet: yours is started but not handed in. <a href="#intake">Finish it</a>.`) : "."}</p>`}
    ${r.scan || council || (mine && r.submittedAt) ? `<div id="scan"></div>` : ""}
    ${character}${sections}${sign}${agreements}
    ${r.sealed ? `<p class="note small">🔒 This file is sealed to the Council.</p>` : ""}
    ${r.hidden && !r.sealed ? `<p class="note small">🔒 ${r.hidden} more line${r.hidden === 1 ? " is" : "s are"} sealed to higher clearance.</p>` : ""}
    ${council ? `<div id="extra" class="extra"></div>` : ""}
    <div id="strip"></div>
    <div id="warline"></div>
    ${(id === me.id && r.submittedAt && !viewingAs()) || council ? `<div class="row" style="margin-top:18px">${id === me.id && r.submittedAt && !viewingAs() ? `<a class="btn" href="#profile">Edit my file</a>` : ""}${council ? `<a class="btn" href="#edit/${esc(id)}">Edit file (Council)</a>` : ""}</div>` : ""}
  </div>`;
  if (mine) todoCard(view.querySelector("#todo"));
  if (council && p.groups) groupSwitches(view.querySelector("#famset"), view.querySelector("#fams"), id);
  if (council && r.canTester) testerSwitch(view.querySelector("#testerset"), view.querySelector("#testertag"), id);
  if (council && r.canModel) modelChoice(view.querySelector("#modelset"), id, r.rules?.model ?? null);
  const scanAt = view.querySelector("#scan");
  if (scanAt) eyes.box(scanAt, { id, scan: r.scan ?? null, own: mine, canChange: council || (mine && Boolean(r.submittedAt)) });
  if (r.character) characterBox(view.querySelector("#character"), r.character, mine);
  if (council) extraFields(view.querySelector("#extra"), id, r.rules?.extra ?? []);
  // when they're free, for those who can see the schedule; quietly left out otherwise
  if (me.canRoster && !p.guest) sched.strip(id).then((html) => { const s = view.querySelector("#strip"); if (s) s.innerHTML = html; }).catch(() => {});
  // their part in the war, if they've played
  if (me.canRoster && !p.guest) warTab.fileLine(id).then((html) => { const s = view.querySelector("#warline"); if (s) s.innerHTML = html; }).catch(() => {});
}

// The character itself, in 3D: the creator's own viewer in a frame, which isn't loaded until it's asked for. It says when
// it's ready, and is then told which character to show. Hiding it, or leaving the file, takes the frame away and all
// it was using with it.
function characterBox(box, saved, mine) {
  box.innerHTML = `<div class="row"><button class="btn" type="button" aria-expanded="false">Show character</button>${mine ? `<a class="small" href="../creator/${saved.model ? "" : "#save"}">${saved.model ? "Cyberware" : "Change it in the Character Creator"}</a>` : ""}</div>
    <p class="note small">In 3D. The first time, it downloads about ${saved.model ? 3 : 9} MB.</p>`;
  const btn = box.querySelector("button"), note = box.querySelector("p");
  let frame = null;
  const onMessage = (e) => {
    if (!frame?.isConnected) return removeEventListener("message", onMessage);
    if (e.source === frame.contentWindow && e.origin === location.origin && e.data?.character === "ready") frame.contentWindow.postMessage(saved.model ? { model: String(saved.model) } : { character: String(saved.code) }, location.origin);
  };
  btn.onclick = () => {
    removeEventListener("message", onMessage);
    if (frame) { frame.remove(); frame = null; } else {
      frame = document.createElement("iframe");
      frame.className = "character"; frame.title = "Character in 3D. Drag to turn."; frame.src = "../creator/view.html";
      addEventListener("message", onMessage);
      box.append(frame);
    }
    btn.textContent = frame ? "Hide character" : "Show character";
    btn.setAttribute("aria-expanded", String(Boolean(frame)));
    note.textContent = frame ? "Drag sideways to turn." : "In 3D.";
  };
}

// The Council's choice of a custom model for them: one of the files in creator/models. They get it, with cyberware, in
// place of the Character Creator. Left out if the list can't be read.
async function modelChoice(box, id, now) {
  let list;
  try { list = (await (await fetch("../creator/models/list.json", { cache: "no-cache" })).json()).map((m) => String(m.id)); } catch { return; }
  if (!box.isConnected) return;
  if (now && !list.includes(now)) list.push(now);
  box.innerHTML = `<h3>Custom model <span class="note small">takes the Character Creator's place for them</span></h3>
    <label class="f"><span>Model</span><select><option value="">None</option>${list.map((m) => `<option value="${esc(m)}"${m === now ? " selected" : ""}>${esc(m)}</option>`).join("")}</select></label><p class="note small" role="status"></p>`;
  const sel = box.querySelector("select"), note = box.querySelector("p");
  sel.onchange = async () => {
    sel.disabled = true; note.textContent = "Saving…";
    try { const r = await ask("council.model.save", { id, model: sel.value || null }); now = r.model; note.textContent = now ? "Saved. It shows on their file next time it's opened." : "Saved. They have the Character Creator again."; }
    catch (e) { sel.value = now ?? ""; note.textContent = e.message; }
    sel.disabled = false;
  };
}

// The Council's switches for them, at the top of a file and of its edit screen (council.js).
const groupPanel = (p) => (p.groups ? `<h3>Family groups <span class="note small">seen by the Council and that family</span></h3><div class="famset" id="famset">${Object.entries(GROUPS).map(([g, name]) => `
      <label class="tick"><input type="checkbox" role="switch" value="${g}"${p.groups.includes(g) ? " checked" : ""}> In the ${name}</label>`).join("")}</div>` : "");
// Each switch saves by itself, right away. If it doesn't save, it goes back.
function groupSwitches(box, tags, id) {
  box.onchange = async (e) => {
    const sw = e.target, on = sw.checked;
    sw.disabled = true;
    try {
      const r = await ask("council.groups.save", { id, group: sw.value, on });
      if (tags) tags.innerHTML = groupTags(r);
      say(box, `Saved: ${on ? "in" : "not in"} the ${GROUPS[sw.value]}.`, true);
    } catch (err) { sw.checked = !on; say(box, err.message, false); }
    sw.disabled = false;
  };
}

// TESTER: they can go into the facility whatever their tier. It saves by itself, right away. The Council page lists everyone who is one.
const testerPanel = (on) => `<h3>Facility <span class="note small">seen by the Council only</span></h3><div class="famset" id="testerset">
      <label class="tick"><input type="checkbox" role="switch"${on ? " checked" : ""}> TESTER: can go into the facility, whatever their clearance</label></div>`;
function testerSwitch(box, tag, id) {
  box.onchange = async (e) => {
    const sw = e.target, on = sw.checked;
    sw.disabled = true;
    try { await ask("council.tester.save", { id, on }); peopleCache = null; if (tag) tag.hidden = !on; say(box, on ? "Saved: a tester. They can go in now." : "Saved: not a tester.", true); }
    catch (err) { sw.checked = !on; say(box, err.message, false); }
    sw.disabled = false;
  };
}

// The Council's own fields on a file (like a detective board card's), seen only by the Council. They're edited on
// the Council's edit screen (council.js); the detective board's People from Personnel brings them along.
function extraFields(box, id, list) {
  if (!box) return;
  const rows = list.filter((f) => String(f.value).trim());
  box.innerHTML = `<h3>Council fields <span class="note small">only the Council sees these</span></h3>
    ${rows.length ? `<dl class="fields">${rows.map((f) => f.type === "link" && /^https?:\/\//i.test(f.value)
      ? `<dd class="link"><a href="${esc(f.value)}" title="${esc(f.value)}" target="_blank" rel="noopener noreferrer">${esc(f.label)}</a></dd>` // the title is the link
      : `<dt>${esc(f.label)}</dt><dd${f.type === "multiline" ? ' class="multi"' : ""}>${esc(f.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(f.value) ? new Date(f.value + "T12:00").toLocaleDateString() : f.value)}</dd>`).join("")}</dl>` : `<p class="note small">None yet: aliases, socials, last seen, anything you want to keep on them.</p>`}
    <div class="row"><a class="btn" href="#edit/${esc(id)}">${list.length ? "Edit fields" : "+ Add fields"}</a></div>`;
}

// One field as a form control.
function control(fd, value, name = fd.id) {
  const v = value ?? "";
  const req = fd.required ? " <em>*</em>" : "";
  const count = fd.max ? `<span class="count" data-for="${esc(name)}">${String(v).length}/${fd.max}</span>` : "";
  const head = `<span>${esc(cleanLabel(fd.label))}${req}${fd.type === "date" && fd.masked ? " · X hides a digit, like 19XX" : ""}${count}</span>`;
  if (fd.type === "select") return `<label class="f">${head}<select name="${esc(name)}"><option value="">Pick one</option>${fd.options.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  if (fd.type === "multiselect") {
    const on = new Set(String(v).split(", ").filter(Boolean));
    return `<fieldset class="f" style="border:0;padding:0;margin:0 0 16px"><label class="f" style="margin:0"><span>${esc(cleanLabel(fd.label))}${req}</span></label><div class="checks">${fd.options.map((o) => `<label><input type="checkbox" name="${esc(name)}" value="${esc(o)}"${on.has(o) ? " checked" : ""}> ${esc(o)}</label>`).join("")}</div></fieldset>`;
  }
  if (fd.type === "paragraph") return `<label class="f">${head}<textarea name="${esc(name)}" maxlength="${fd.max ?? 2000}">${esc(v)}</textarea></label>`;
  const extra = fd.type === "date" && fd.masked ? ` placeholder="MM/DD/YYYY" autocapitalize="characters" title="X for any digit to leave out, or just the year: 19XX"` // the number pad has no X
    : fd.type === "date" ? ` placeholder="${esc(fd.placeholder ?? "MM/DD/YYYY")}" inputmode="numeric"` : fd.type === "initials" ? ` autocapitalize="characters" style="max-width:140px"` : "";
  return `<label class="f">${head}<input type="text" name="${esc(name)}" value="${esc(v)}" maxlength="${fd.max ?? 200}"${extra}></label>`;
}
function valuesOf(formEl, fields) {
  const out = {};
  for (const fd of fields) {
    if (fd.type === "multiselect") out[fd.id] = [...formEl.querySelectorAll(`input[name="${CSS.escape(fd.id)}"]:checked`)].map((x) => x.value);
    else out[fd.id] = formEl.elements[fd.id]?.value ?? "";
  }
  return out;
}
function liveCounts(formEl) {
  formEl.addEventListener("input", (e) => {
    const c = formEl.querySelector(`.count[data-for="${CSS.escape(e.target.name ?? "")}"]`);
    if (c) c.textContent = `${e.target.value.length}/${c.textContent.split("/")[1]}`;
  });
}

// Saves a patch, in as many requests as it takes to fit Discord's message size.
async function sendPatch(op, patch, extra = {}) {
  const entries = Object.entries(patch);
  if (!entries.length) return null;
  const s = session();
  if (entries.length === 1 || (await mb.fits({ op, pass: s.pass, patch, ...extra }))) return ask(op, { patch, ...extra });
  const half = Math.ceil(entries.length / 2);
  await sendPatch(op, Object.fromEntries(entries.slice(0, half)), extra);
  return sendPatch(op, Object.fromEntries(entries.slice(half)), extra);
}

async function intakeView() {
  const view = stage, loading = loadingOn(view), failed = failedOn(view);
  loading("Opening your intake");
  let f, r;
  try { [f, r] = await Promise.all([form(), ask("intake")]); } catch (e) { return failed(e); }
  let answers = { ...r.answers };
  const visible = () => f.steps.filter((s) => !s.showIf || answers[s.showIf.field] === s.showIf.equals);
  const done = (s) => s.fields.every((fd) => !fd.required || String(answers[fd.id] ?? "").trim()) && (!isAgreement(s) || answers[`${s.id}_agree`] === "I agree");
  const start = () => { const k = visible().findIndex((s) => !done(s)); draw(k === -1 ? visible().length - 1 : k); }; // all filled in: the last step, where it's handed in
  if (r.state === "submitted") {
    view.innerHTML = `<div class="panel"><h2>Intake handed in</h2>
      <p>Your intake is on file${r.submittedAt ? ` since ${esc(new Date(r.submittedAt.replace(" ", "T") + "Z").toLocaleDateString())}` : ""}. To change your callsign, pronouns or operative, <a href="#profile">edit your file</a> instead.</p>
      <p class="note small">Redoing the intake starts a new one from your answers; you sign the agreements again, and the Council sees it as a new intake.</p>
      <div class="row"><button class="btn" type="button" id="redo">Redo my intake</button></div></div>`;
    view.querySelector("#redo").onclick = () => {
      // the same as Core Systems' redo: agreements and signature are given fresh
      for (const s of f.steps.filter(isAgreement)) { delete answers[`${s.id}_agree`]; for (const fd of s.fields) delete answers[fd.id]; }
      for (const k of ["legal_name", "final_agreement", "form_date"]) delete answers[k];
      start();
    };
    return;
  }
  function draw(i) {
    const steps = visible(), step = steps[i], last = i === steps.length - 1;
    const articles = isAgreement(step) ? step.articles.map(([t, x]) => `<div class="article"><b>${esc(t)}</b>${esc(x)}</div>`).join("") + `<p class="note small">${esc(step.agreeHeader ?? "Agree")}: enter your initials.</p>` : "";
    view.innerHTML = `<h2>Intake</h2>
      <ol class="steps">${steps.map((s, k) => `<li><button type="button" data-k="${k}" class="${done(s) ? "done" : ""}"${k === i ? ' aria-current="step"' : ""}>${esc(s.label)}</button></li>`).join("")}</ol>
      <form class="panel" novalidate>
        <h2>${esc(step.title ?? step.label)}</h2>${articles}
        ${step.fields.map((fd) => control(fd, Array.isArray(answers[fd.id]) ? answers[fd.id].join(", ") : answers[fd.id])).join("")}
        ${last ? `<p class="note small">${esc(f.finalAgreement ?? "")}</p>${steps.every(done) ? `<p class="msg ok">Everything's filled in. The Council doesn't have it until you press the button below.</p>` : ""}` : ""}
        <div class="row">${i > 0 ? `<button class="btn" type="button" id="back">Back</button>` : ""}
          <button class="btn main" type="submit">${last ? "Save and hand in" : "Save and next"}</button></div>
      </form>`;
    const el = view.querySelector("form");
    liveCounts(el);
    const save = async () => {
      // only what changed, so looking through the steps doesn't send (or start) anything
      const flat = (v) => (Array.isArray(v) ? v.join(", ") : String(v ?? "").trim());
      const patch = Object.fromEntries(Object.entries(valuesOf(el, step.fields)).filter(([k, v]) => flat(v) !== flat(answers[k])));
      if (!Object.keys(patch).length) return null;
      const res = await sendPatch("intake.save", patch);
      for (const [k, v] of Object.entries(patch)) answers[k] = Array.isArray(v) ? v.join(", ") : v.trim();
      if (isAgreement(step)) answers[`${step.id}_agree`] = answers[step.fields[0].id] ? "I agree" : "";
      return res;
    };
    // to another step: only once this one is saved, so nothing typed is lost
    const leave = async (to) => {
      const btns = view.querySelectorAll(".steps button, form .row button");
      for (const b of btns) b.disabled = true;
      try { await save(); } catch (e) {
        for (const b of btns) b.disabled = false;
        return say(el, `${e.message} This step isn't saved yet, so you're still on it.`, false);
      }
      draw(Math.max(0, visible().findIndex((s) => s.id === to.id)));
    };
    view.querySelectorAll(".steps button").forEach((b) => (b.onclick = () => leave(steps[Number(b.dataset.k)])));
    view.querySelector("#back")?.addEventListener("click", () => leave(steps[i - 1]));
    el.onsubmit = async (e) => {
      e.preventDefault();
      const btn = el.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await save();
        if (!last) return draw(Math.min(i + 1, visible().length - 1));
        const missing = visible().filter((s) => !done(s));
        if (missing.length) { btn.disabled = false; return say(el, `Still to finish: ${missing.map((s) => s.label).join(", ")}.`, false); }
        const out = await ask("intake.submit");
        const s = session(); s.me.intake = "submitted"; s.me.onFile = true; setSession(s); chrome(s);
        view.innerHTML = `<div class="panel"><h2>Handed in</h2><p>${esc(out.text)}</p><div class="row"><a class="btn main" href="#me">See my file</a></div></div>`;
      } catch (err) { btn.disabled = false; say(el, err.message, false); }
    };
  }
  start();
}

async function profileView() {
  const view = stage, loading = loadingOn(view), failed = failedOn(view);
  loading("Opening your file");
  let f, r;
  try { [f, r] = await Promise.all([form(), ask("profile")]); } catch (e) { return failed(e); }
  if (!r.onFile) { view.innerHTML = `<div class="panel"><h2>Nothing to edit yet</h2><p>Hand in your <a href="#intake">intake</a> first; then you can keep your file up to date here.</p></div>`; return; }
  const defs = fieldsOf(f.steps);
  const fields = Object.keys(r.fields).map((k) => defs.get(k)).filter(Boolean);
  view.innerHTML = `<form class="panel" novalidate><h2>Edit my file</h2>
    <p class="note small">These change what your file shows. Your signed intake stays as it was; the Council can still see both. Empty a box to go back to your intake's answer.</p>
    ${fields.map((fd) => control({ ...fd, required: false }, r.fields[fd.id])).join("")}
    <div class="row"><button class="btn main" type="submit">Save</button><a class="btn" href="#me">Back to my file</a></div></form>`;
  const el = view.querySelector("form");
  liveCounts(el);
  el.onsubmit = async (e) => {
    e.preventDefault();
    const now = valuesOf(el, fields), patch = {};
    for (const [k, v] of Object.entries(now)) {
      const flat = Array.isArray(v) ? v.join(", ") : v.trim();
      if (flat !== String(r.fields[k] ?? "")) patch[k] = v;
    }
    if (!Object.keys(patch).length) return say(el, "Nothing changed.", true);
    const btn = el.querySelector("[type=submit]"); btn.disabled = true;
    try {
      await sendPatch("profile.save", patch);
      for (const [k, v] of Object.entries(patch)) r.fields[k] = Array.isArray(v) ? v.join(", ") : v.trim();
      say(el, "Saved.", true);
    } catch (err) { say(el, err.message, false); }
    btn.disabled = false;
  };
}

// ---------- routing ----------
let peopleCache = null, peoplePending = false; // the roster, for the Council's View as list
function gotPeople(people) {
  peopleCache = people;
  const bar = document.getElementById("viewas");
  if (!bar.hidden) pages.council.drawBar(bar, people);
}
// The site's yellow takes the colour of the signed-in member's Discord picture: its most common vivid hue,
// made bright enough to read on black. Kept per picture, so it's worked out once. A grey picture keeps the yellow.
const ACCENT = "pw-accent";
async function accentOf(url) {
  const kept = (() => { try { return JSON.parse(localStorage.getItem(ACCENT) || "null"); } catch { return null; } })();
  if (kept?.url === url) return kept.color;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const cv = document.createElement("canvas"); cv.width = cv.height = 32;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 32, 32);
  const px = g.getImageData(0, 0, 32, 32).data, bins = new Array(36).fill(0);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, gr = px[i + 1] / 255, b = px[i + 2] / 255, a = px[i + 3];
    if (a < 128) continue;
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), d = mx - mn, l = (mx + mn) / 2;
    if (d < 0.12 || l < 0.12 || l > 0.92) continue; // grey, near black or near white
    const h = (mx === r ? ((gr - b) / d) % 6 : mx === gr ? (b - r) / d + 2 : (r - gr) / d + 4) * 60;
    bins[Math.floor(((h + 360) % 360) / 10)] += d; // vivid pixels count for more
  }
  const best = bins.indexOf(Math.max(...bins));
  // most of the picture grey: no colour to take
  const color = bins[best] < 20 ? null : (() => {
    // the average hue around the winning bin, as a bright, readable colour
    let x = 0, y = 0;
    for (const k of [best - 1, best, best + 1]) { const w = bins[(k + 36) % 36], a = ((k + 0.5) * 10 * Math.PI) / 180; x += Math.cos(a) * w; y += Math.sin(a) * w; }
    const h = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
    return `hsl(${h} 90% ${h > 200 && h < 290 ? 68 : 60}%)`; // blues and violets read darker, so lighter
  })();
  try { localStorage.setItem(ACCENT, JSON.stringify({ url, color })); } catch { /* full */ }
  return color;
}
let accentFor = null;
function applyAccent(url) {
  if (url === accentFor) return;
  accentFor = url;
  const set = (c) => { if (accentFor === url) c ? document.documentElement.style.setProperty("--amber", c) : document.documentElement.style.removeProperty("--amber"); };
  if (!url) return set(null);
  accentOf(url).then(set, () => set(null));
}

// The title, the tabs and the Council's bar.
function chrome(s) {
  applyAccent(s?.me?.avatar ?? null);
  // Signed out, or not in the server: the public documents are still there to read.
  const inside = Boolean(s && s.me.inServer !== false);
  tabs.hidden = !ready();
  for (const a of tabs.querySelectorAll("a")) a.hidden = !inside && !["signin", "documents"].includes(a.dataset.r);
  tabs.querySelector('[data-r="signin"]').hidden = inside;
  tabs.querySelector('[data-r="signin"]').textContent = s ? "Join" : "Sign in";
  document.getElementById("signout").hidden = !inside;
  const bar = document.getElementById("viewas");
  setLight();
  if (!s) { who.textContent = "Files are sealed. Sign in to open them."; bar.hidden = true; return; }
  if (s.me.inServer === false) { who.textContent = `Signed in as ${s.me.name}`; bar.hidden = true; return; }
  const isCouncil = s.me.tier === "council";
  if (!isCouncil) sessionStorage.removeItem("pw-as");
  const as = viewingAs(), me = meNow();
  who.textContent = as ? `Signed in as ${s.me.name} · viewing as ${as.me.viewingAs.name}` : `Signed in as ${me.name} · ${me.tierLabel}`;
  tabs.querySelector('[data-r="roster"]').hidden = !me.canRoster;
  tabs.querySelector('[data-r="schedule"]').hidden = !me.canRoster;
  tabs.querySelector('[data-r="war"]').hidden = !me.canRoster;
  tabs.querySelector('[data-r="messages"]').hidden = !s.chat || Boolean(as); // only you read your messages, so not while viewing as someone
  const tierOnly = Boolean(as?.as.tier); // viewing as a tier: there's no "own file"
  tabs.querySelector('[data-r="me"]').hidden = tierOnly;
  tabs.querySelector('[data-r="intake"]').hidden = Boolean(as);
  tabs.querySelector('[data-r="profile"]').hidden = Boolean(as) || (me.onFile === undefined ? me.intake === "none" : !me.onFile); // nothing to edit before an intake
  tabs.querySelector('[data-r="council"]').hidden = !isCouncil || Boolean(as);
  document.body.classList.toggle("viewing-as", Boolean(as));
  bar.hidden = !isCouncil;
  if (isCouncil) {
    pages.council.drawBar(bar, peopleCache);
    // the roster page asks for the same list itself
    if (!peopleCache && !peoplePending && (as || !/^(#roster)?$/.test(location.hash))) {
      peoplePending = true;
      ask("roster", { as: undefined }).then((x) => gotPeople(x.people)).catch(() => {}).finally(() => { peoplePending = false; });
    }
  }
}

// Signed in for the War map, but not in the server: nothing of Personnel is theirs to see.
function outsiderView() {
  const view = stage;
  view.innerHTML = `<div class="panel"><h2>Not in the server</h2><p>You're signed in, so you can play the War. Personnel files are only for members of the Outer Heaven Discord.</p>
    <div class="row"><a class="btn main" href="https://discord.gg/By6V7quSFK" target="_blank" rel="noopener">Join the Discord</a><button class="btn" type="button" id="joined">I've joined: check again</button><a class="btn" href="../board/war.html">Open the War</a><button class="btn" type="button" id="out">Sign out</button></div></div>`;
  view.querySelector("#out").onclick = signOut;
  view.querySelector("#joined").onclick = async (e) => {
    e.target.disabled = true;
    try { await refreshMe(); } catch (err) { say(view.querySelector(".panel"), err.status === 403 ? "Core Systems doesn't see you in the server yet. Check you joined with this Discord account." : err.message, false); }
    e.target.disabled = false;
  };
}

function render() {
  const s = session();
  freshStage();
  chrome(s);
  const [page, which] = location.hash.replace(/^#/, "").split("/");
  if (!s || s.me.inServer === false) {
    const reading = page === "documents" && ready();
    for (const a of tabs.querySelectorAll("a")) a.dataset.r === (reading ? "documents" : "signin") ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    if (reading) return pages.docs.page(which);
    return s ? outsiderView() : signedOutView();
  }
  const isCouncil = s.me.tier === "council", as = viewingAs(), me = meNow(), tierOnly = Boolean(as?.as.tier);
  const { council, sched, warTab, chat } = pages, view = stage;
  const h = location.hash.replace(/^#/, "") || (me.canRoster ? "roster" : "me");
  const [route, arg] = h.split("/");
  for (const a of tabs.querySelectorAll("a")) a.toggleAttribute("aria-current", a.dataset.r === route || (route === "file" && arg === me.id && a.dataset.r === "me"));
  for (const a of tabs.querySelectorAll("a[aria-current]")) a.setAttribute("aria-current", "page");
  if (route === "roster" && me.canRoster) return rosterView();
  if (route === "war" && me.canRoster) return warTab.warView();
  if (route === "documents") return pages.docs.page(arg);
  if (route === "messages" && me.tier && !as) return chat.messagesView();
  if (route === "schedule" && me.canRoster) return arg === "mine" && !as ? sched.mineView() : sched.groupView();
  if (route === "council" && isCouncil && !as) return council.fieldsView();
  if (route === "edit" && isCouncil && !as && /^\d{15,25}$/.test(arg ?? "")) return council.editView(arg);
  if (tierOnly) {
    if (route === "file" && /^\d{15,25}$/.test(arg ?? "")) return fileView(arg);
    if (me.canRoster) return rosterView();
    view.innerHTML = `<div class="panel"><h2>${esc(as.me.viewingAs.name)}</h2><p>Below the roster's clearance level, members see only their own file and the intake form; nothing of anyone else's. To see one of them exactly as they would, pick that member under View as.</p></div>`;
    return;
  }
  if ((route === "intake" || route === "profile") && as) return fileView(me.id);
  if (route === "file" && /^\d{15,25}$/.test(arg ?? "")) return fileView(arg);
  if (route === "intake") return intakeView();
  if (route === "profile") return profileView();
  return fileView(me.id);
}

function signOut() { sessionStorage.removeItem("pw-as"); peopleCache = todo = health = null; meAt = 0; setUnread(0); setSession(null); history.replaceState(null, "", location.pathname + HOME); render(); }
document.getElementById("signout").onclick = signOut;
addEventListener("hashchange", () => {
  if (location.hash === "#login" && !session() && ready()) { history.replaceState(null, "", location.pathname + location.search); return login(); }
  if (!/access_token=|error=/.test(location.hash)) render();
});
(async () => {
  if (HOME && !location.hash) history.replaceState(null, "", location.pathname + location.search + HOME);
  const h = await liveHook();
  if (h) config.webhook = h;
  if (ready()) mb = mailbox(config);
  if (mb && (await finishLogin())) { if (session()) { render(); freshen(60000); } return; }
  // #login: the War map sent you here to log in with Discord
  if (location.hash === "#login") {
    if (session() && sessionStorage.getItem(RETURN)) { const back = sessionStorage.getItem(RETURN); sessionStorage.removeItem(RETURN); location.href = back; return; }
    history.replaceState(null, "", location.pathname + location.search);
    if (ready()) return login();
  }
  render();
  freshen(60000);
})();
