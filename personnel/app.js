// Personnel: the roster, members' files, the intake form and your own file. Signed in with Discord
// (OAuth implicit grant, scope identify): the token goes to Core Systems once, sealed, and Core Systems
// answers with its own pass, kept here until it runs out. Which lines of a file you see is decided by
// Core Systems from your Discord roles, never by this page.
import config from "./config.js";
import { scheduleViews } from "./schedule.js";
import { councilViews, viewingAs } from "./council.js";
import { mailbox, MailboxError } from "./mailbox.js";

const SESSION = "pw-session", FORM = "pw-form", STATE = "pw-oauth-state";
const view = document.getElementById("view"), tabs = document.getElementById("tabs"), who = document.getElementById("who");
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
const READS = new Set(["me", "form", "intake", "profile", "roster", "dossier", "avail", "avail.group"]);
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const meNow = () => (viewingAs()?.me ?? session()?.me);
const session = () => { const s = read(SESSION); return s && s.exp > Date.now() ? s : null; };
const setSession = (s) => (s ? localStorage.setItem(SESSION, JSON.stringify(s)) : (localStorage.removeItem(SESSION), localStorage.removeItem(FORM)));

async function ask(op, extra = {}) {
  const s = session();
  if (!s && op !== "login") throw new MailboxError("Your sign-in has run out. Log in with Discord again.", 401);
  const v = viewingAs();
  const req = { op, ...(s ? { pass: s.pass } : {}), ...(v && READS.has(op) && !("as" in extra) ? { as: v.as } : {}), ...extra };
  const used = config.webhook;
  try {
    try {
      return await mb.ask(req);
    } catch (e) {
      // the webhook is gone: Core Systems will have made a new one and published it. Pick it up and try once more.
      // (Requests made together all fail together; the first to get here switches, the rest just retry.)
      if (e.status !== 503) throw e;
      const h = await liveHook();
      if (!h || h === used) throw new MailboxError("Core Systems is setting up a new mailbox. Try again in a few minutes.", 503);
      if (h !== config.webhook) { config.webhook = h; mb = mailbox(config); }
      return await mb.ask(req);
    }
  } catch (e) {
    if (e.status === 401) { setSession(null); render(); }
    throw e;
  }
}

const RETURN = "pw-return"; // set by the War map (board/war/front-ui.js) before sending you here to log in
function login() {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(STATE, state);
  const redirect = location.origin + location.pathname;
  location.href = `${config.authorizeUrl ?? "https://discord.com/oauth2/authorize"}?${new URLSearchParams({ client_id: config.clientId, response_type: "token", redirect_uri: redirect, scope: "identify", state, prompt: "none" })}`;
}

// Back from Discord: #access_token=...&state=... The token is used once and never stored.
async function finishLogin() {
  const p = new URLSearchParams(location.hash.slice(1));
  const token = p.get("access_token"), error = p.get("error");
  if (!token && !error) return false;
  const want = sessionStorage.getItem(STATE);
  sessionStorage.removeItem(STATE);
  history.replaceState(null, "", location.pathname + location.search);
  if (error) return say(view, "Discord login was cancelled.", false), true;
  if (!want || p.get("state") !== want) return say(view, "That login didn't start on this page, so it wasn't used. Try again.", false), true;
  view.innerHTML = `<p class="loading">Checking your login with Core Systems</p>`;
  try {
    const r = await ask("login", { token });
    const exp = JSON.parse(atob(r.pass.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).e;
    sessionStorage.removeItem("pw-as"); // a new login starts as yourself
    setSession({ pass: r.pass, exp, me: r.me });
    // sent here from the War map to log in: back there, signed in (same sign-in for both)
    const back = sessionStorage.getItem(RETURN);
    sessionStorage.removeItem(RETURN);
    if (back && /^\/[\w\/.-]*(\?[\w=&.-]*)?(#[\w\/-]*)?$/.test(back)) { location.href = back; return true; }
    location.hash = r.me.canRoster ? "#roster" : "#me";
  } catch (e) {
    say(view, e.message, false);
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
const tierTag = (p) => `<span class="tier ${esc(p.tier ?? "")}">${esc(p.tierLabel ?? "No tier")}</span>`;
const loading = (what) => (view.innerHTML = `<p class="loading">${esc(what)}</p>`);
const failed = (e) => { view.innerHTML = `<div class="panel"><p>${esc(e.message)}</p><button class="btn" type="button" id="again">Try again</button></div>`; view.querySelector("#again").onclick = render; };

const council = councilViews({ ask, esc, say, view, loading: (w) => loading(w), failed: (e) => failed(e), form: () => form(), fieldsOf: (s) => fieldsOf(s),
  control: (...x) => control(...x), valuesOf: (...x) => valuesOf(...x), liveCounts: (x) => liveCounts(x), sendPatch: (...x) => sendPatch(...x),
  isAgreement: (s) => isAgreement(s), cleanLabel: (l) => cleanLabel(l), render: () => render() });
const sched = scheduleViews({ ask, esc, say, view, loading: (w) => loading(w), failed: (e) => failed(e), session: () => session() });

// ---------- views ----------
function signedOutView() {
  if (!ready()) {
    view.innerHTML = `<div class="panel"><h2>Not connected yet</h2><p class="note">This page isn't hooked up to Core Systems yet (personnel/config.js).</p></div>`;
    return;
  }
  view.innerHTML = `<div class="panel">
    <h2>Sign in</h2>
    <p>Personnel files are for members of the Outer Heaven Discord. Sign in with Discord and Core Systems shows you what your tier may see.</p>
    <p class="note small">Discord only tells Core Systems who you are (the "identify" permission). Everything between this page and Core Systems is encrypted; your sign-in lasts 12 hours on this device.</p>
    <div class="row"><button class="btn main" type="button" id="go">Log in with Discord</button></div>
  </div>`;
  view.querySelector("#go").onclick = login;
}

async function rosterView() {
  loading("Opening the roster");
  let r;
  try { r = await ask("roster"); } catch (e) { return failed(e); }
  const people = r.people;
  view.innerHTML = `<h2>Roster <span class="note small">${people.length}</span></h2>
    <input type="search" class="filter" placeholder="Find a name, callsign or operative" aria-label="Filter the roster">
    <div id="groups"></div>`;
  const groups = view.querySelector("#groups");
  const draw = (q) => {
    const want = q.trim().toLowerCase();
    const shown = people.filter((p) => !want || [p.name, p.callName, p.callsign, p.operative].some((x) => String(x ?? "").toLowerCase().includes(want)));
    const byTier = new Map();
    for (const p of shown) byTier.set(p.tierLabel, [...(byTier.get(p.tierLabel) ?? []), p]);
    groups.innerHTML = [...byTier].map(([label, list]) => `<h3>${esc(label)} · ${list.length}</h3><div class="grid">${list.map((p) => `
      <a class="card${p.onFile ? "" : " unfiled"}" href="#file/${esc(p.id)}">${avatar(p)}<div class="t">
        <b>${esc(p.callsign || p.callName || p.name)}</b>
        <span>${esc(p.name)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ""}</span>
        <span>${p.hidden ? "Hidden · " : ""}${p.operative ? `Operative: ${esc(p.operative)}` : p.onFile ? "On file" : "No intake on file"}</span>
      </div></a>`).join("")}</div>`).join("") || `<p class="note">No one matches.</p>`;
  };
  view.querySelector(".filter").oninput = (e) => draw(e.target.value);
  draw("");
}

async function fileView(id) {
  const me = meNow(), council = session().me.tier === "council" && !viewingAs();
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
  const when = r.submittedAt ? new Date(r.submittedAt.replace(" ", "T") + "Z").toLocaleDateString() : null;
  view.innerHTML = `<div class="panel">
    <div class="file-head">${avatar(p)}<div><h2>${esc(p.callsign || p.callName || p.name)}</h2><div class="row">${tierTag(p)}${r.rules?.sealed ? `<span class="tier sealed">Sealed</span>` : ""}${r.rules?.hidden ? `<span class="tier sealed">Hidden</span>` : ""}<span class="note small">${esc(p.name)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ""}</span></div></div></div>
    ${r.submittedAt ? `<p class="note small">Intake on file since ${esc(when)}${r.source === "google_form" ? " (copied from the Google Form)" : ""}.</p>` : `<p class="note">No intake on file${id === me.id ? (viewingAs() ? " yet." : ` yet. <a href="#intake">Start it</a>.`) : "."}</p>`}
    ${sections}${sign}${agreements}
    ${r.sealed ? `<p class="note small">🔒 This file is sealed to the Council.</p>` : ""}
    ${r.hidden && !r.sealed ? `<p class="note small">🔒 ${r.hidden} more line${r.hidden === 1 ? " is" : "s are"} sealed to higher tiers.</p>` : ""}
    ${council ? `<div id="extra" class="extra"></div>` : ""}
    <div id="strip"></div>
    ${(id === me.id && r.submittedAt && !viewingAs()) || council ? `<div class="row" style="margin-top:18px">${id === me.id && r.submittedAt && !viewingAs() ? `<a class="btn" href="#profile">Edit my file</a>` : ""}${council ? `<a class="btn" href="#edit/${esc(id)}">Edit file (Council)</a>` : ""}</div>` : ""}
  </div>`;
  if (council) extraFields(view.querySelector("#extra"), id, r.rules?.extra ?? []);
  // when they're free, for those who can see the schedule; quietly left out otherwise
  if (me.canRoster) sched.strip(id).then((html) => { const s = view.querySelector("#strip"); if (s) s.innerHTML = html; }).catch(() => {});
}

// The Council's own fields on a file (like a detective board card's): any name, any value, seen only by the
// Council. Saved together with council.extra.save; the detective board's People from Personnel brings them along.
const XTYPES = [["text", "Text"], ["multiline", "Multi-line"], ["date", "Date"], ["number", "Number"]];
function extraFields(box, id, list, editing = false, msg = "") {
  if (!box) return;
  const rows = list.filter((f) => String(f.value).trim());
  if (!editing) {
    box.innerHTML = `<h3>Council fields <span class="note small">only the Council sees these</span></h3>
      ${rows.length ? `<dl class="fields">${rows.map((f) => `<dt>${esc(f.label)}</dt><dd${f.type === "multiline" ? ' class="multi"' : ""}>${esc(f.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(f.value) ? new Date(f.value + "T12:00").toLocaleDateString() : f.value)}</dd>`).join("")}</dl>` : `<p class="note small">None yet: aliases, socials, last seen, anything you want to keep on them.</p>`}
      ${list.length > rows.length ? `<p class="note small">${list.length - rows.length} empty field${list.length - rows.length === 1 ? "" : "s"}.</p>` : ""}
      <div class="row"><button type="button" class="btn" id="xedit">${list.length ? "Edit fields" : "+ Add fields"}</button></div><p class="msg ok small">${esc(msg)}</p>`;
    box.querySelector("#xedit").onclick = () => extraFields(box, id, list.length ? list : [{ label: "", type: "text", value: "" }], true);
    return;
  }
  const work = list.map((f) => ({ ...f }));
  const draw = () => {
    box.innerHTML = `<h3>Council fields <span class="note small">only the Council sees these</span></h3>
      <div class="xrows">${work.map((f, i) => `<div class="xrow" data-i="${i}">
        <input class="xl" type="text" maxlength="60" placeholder="Field name, e.g. Alias" value="${esc(f.label)}" aria-label="Field name">
        <select class="xt" aria-label="Kind">${XTYPES.map(([v, l]) => `<option value="${v}"${v === f.type ? " selected" : ""}>${l}</option>`).join("")}</select>
        ${f.type === "multiline" ? `<textarea class="xv" maxlength="4000" aria-label="Value">${esc(f.value)}</textarea>` : `<input class="xv" type="${f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}" maxlength="500" value="${esc(f.value)}" aria-label="Value">`}
        <span class="xbtns"><button type="button" class="btn sm" data-up${i ? "" : " disabled"} aria-label="Move up">↑</button><button type="button" class="btn sm" data-rm aria-label="Remove">✕</button></span></div>`).join("")}</div>
      <div class="row"><button type="button" class="btn sm" id="xadd">+ Add field</button></div>
      <div class="row" style="margin-top:12px"><button type="button" class="btn main" id="xsave">Save fields</button><button type="button" class="btn" id="xcancel">Cancel</button></div><p class="msg small" id="xmsg"></p>`;
    const read = () => { for (const row of box.querySelectorAll(".xrow")) { const f = work[+row.dataset.i]; f.label = row.querySelector(".xl").value; f.type = row.querySelector(".xt").value; f.value = row.querySelector(".xv").value; } };
    for (const row of box.querySelectorAll(".xrow")) {
      const i = +row.dataset.i;
      row.querySelector(".xt").onchange = () => { read(); draw(); };
      row.querySelector("[data-rm]").onclick = () => { read(); work.splice(i, 1); draw(); };
      row.querySelector("[data-up]").onclick = () => { read(); [work[i - 1], work[i]] = [work[i], work[i - 1]]; draw(); };
    }
    box.querySelector("#xadd").onclick = () => { read(); work.push({ label: "", type: "text", value: "" }); draw(); box.querySelector(".xrow:last-child .xl")?.focus(); };
    box.querySelector("#xcancel").onclick = () => extraFields(box, id, list);
    box.querySelector("#xsave").onclick = async (e) => {
      read();
      const keep = work.filter((f) => f.label.trim() || f.value.trim());
      if (keep.some((f) => !f.label.trim())) { const m = box.querySelector("#xmsg"); m.textContent = "Give every field a name, or remove it."; m.className = "msg bad small"; return; }
      e.target.disabled = true;
      try { const r = await ask("council.extra.save", { id, extra: keep }); extraFields(box, id, r.extra, false, "Saved."); }
      catch (err) { e.target.disabled = false; const m = box.querySelector("#xmsg"); m.textContent = err.message; m.className = "msg bad small"; }
    };
  };
  draw();
}

// One field as a form control.
function control(fd, value, name = fd.id) {
  const v = value ?? "";
  const req = fd.required ? " <em>*</em>" : "";
  const count = fd.max ? `<span class="count" data-for="${esc(name)}">${String(v).length}/${fd.max}</span>` : "";
  const head = `<span>${esc(cleanLabel(fd.label))}${req}${count}</span>`;
  if (fd.type === "select") return `<label class="f">${head}<select name="${esc(name)}"><option value="">Pick one</option>${fd.options.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  if (fd.type === "multiselect") {
    const on = new Set(String(v).split(", ").filter(Boolean));
    return `<fieldset class="f" style="border:0;padding:0;margin:0 0 16px"><label class="f" style="margin:0"><span>${esc(cleanLabel(fd.label))}${req}</span></label><div class="checks">${fd.options.map((o) => `<label><input type="checkbox" name="${esc(name)}" value="${esc(o)}"${on.has(o) ? " checked" : ""}> ${esc(o)}</label>`).join("")}</div></fieldset>`;
  }
  if (fd.type === "paragraph") return `<label class="f">${head}<textarea name="${esc(name)}" maxlength="${fd.max ?? 2000}">${esc(v)}</textarea></label>`;
  const extra = fd.type === "date" ? ` placeholder="${esc(fd.placeholder ?? "MM/DD/YYYY")}" inputmode="numeric"` : fd.type === "initials" ? ` autocapitalize="characters" style="max-width:140px"` : "";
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
  loading("Opening your intake");
  let f, r;
  try { [f, r] = await Promise.all([form(), ask("intake")]); } catch (e) { return failed(e); }
  let answers = { ...r.answers };
  const visible = () => f.steps.filter((s) => !s.showIf || answers[s.showIf.field] === s.showIf.equals);
  const done = (s) => s.fields.every((fd) => !fd.required || String(answers[fd.id] ?? "").trim()) && (!isAgreement(s) || answers[`${s.id}_agree`] === "I agree");
  const start = () => { const k = visible().findIndex((s) => !done(s)); draw(k === -1 ? 0 : k); };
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
        ${last ? `<p class="note small">${esc(f.finalAgreement ?? "")}</p>` : ""}
        <div class="row">${i > 0 ? `<button class="btn" type="button" id="back">Back</button>` : ""}
          <button class="btn main" type="submit">${last ? "Save and hand in" : "Save and next"}</button></div>
      </form>`;
    const el = view.querySelector("form");
    liveCounts(el);
    const save = async () => {
      const patch = valuesOf(el, step.fields);
      const res = await sendPatch("intake.save", patch);
      for (const [k, v] of Object.entries(patch)) answers[k] = Array.isArray(v) ? v.join(", ") : v.trim();
      if (isAgreement(step)) answers[`${step.id}_agree`] = answers[step.fields[0].id] ? "I agree" : "";
      return res;
    };
    view.querySelectorAll(".steps button").forEach((b) => (b.onclick = async () => { try { await save(); } catch {} draw(Number(b.dataset.k)); }));
    view.querySelector("#back")?.addEventListener("click", async () => { try { await save(); } catch {} draw(i - 1); });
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
        const s = session(); s.me.intake = "submitted"; setSession(s);
        view.innerHTML = `<div class="panel"><h2>Handed in</h2><p>${esc(out.text)}</p><div class="row"><a class="btn main" href="#me">See my file</a></div></div>`;
      } catch (err) { btn.disabled = false; say(el, err.message, false); }
    };
  }
  start();
}

async function profileView() {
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
let peopleCache = null; // the roster, for the Council's View as list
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

function render() {
  const s = session();
  applyAccent(s?.me?.avatar ?? null);
  tabs.hidden = !s;
  if (!s) { who.textContent = "Files are sealed. Sign in to open them."; return signedOutView(); }
  if (s.me.inServer === false) {
    // signed in for the War map, but not in the server: nothing of Personnel is theirs to see
    who.textContent = `Signed in as ${s.me.name}`;
    tabs.hidden = true;
    view.innerHTML = `<div class="panel"><h2>Not in the server</h2><p>You're signed in, so you can play the War. Personnel files are only for members of the Outer Heaven Discord.</p><p><a class="btn" href="../board/war.html">Open the War</a></p></div>`;
    return;
  }
  const isCouncil = s.me.tier === "council";
  if (!isCouncil) sessionStorage.removeItem("pw-as");
  const as = viewingAs(), me = meNow();
  who.textContent = as ? `Signed in as ${s.me.name} · viewing as ${as.me.viewingAs.name}` : `Signed in as ${me.name} · ${me.tierLabel}`;
  tabs.querySelector('[data-r="roster"]').hidden = !me.canRoster;
  tabs.querySelector('[data-r="schedule"]').hidden = !me.canRoster;
  const tierOnly = Boolean(as?.as.tier); // viewing as a tier: there's no "own file"
  tabs.querySelector('[data-r="me"]').hidden = tierOnly;
  tabs.querySelector('[data-r="intake"]').hidden = Boolean(as);
  tabs.querySelector('[data-r="profile"]').hidden = Boolean(as);
  tabs.querySelector('[data-r="council"]').hidden = !isCouncil || Boolean(as);
  document.body.classList.toggle("viewing-as", Boolean(as));
  const bar = document.getElementById("viewas");
  bar.hidden = !isCouncil;
  if (isCouncil) {
    council.drawBar(bar, peopleCache);
    if (!peopleCache) ask("roster", { as: undefined }).then((x) => { peopleCache = x.people; council.drawBar(bar, peopleCache); }).catch(() => {});
  }
  const h = location.hash.replace(/^#/, "") || (me.canRoster ? "roster" : "me");
  const [route, arg] = h.split("/");
  for (const a of tabs.querySelectorAll("a")) a.toggleAttribute("aria-current", a.dataset.r === route || (route === "file" && arg === me.id && a.dataset.r === "me"));
  for (const a of tabs.querySelectorAll("a[aria-current]")) a.setAttribute("aria-current", "page");
  if (route === "roster" && me.canRoster) return rosterView();
  if (route === "schedule" && me.canRoster) return arg === "mine" && !as ? sched.mineView() : sched.groupView();
  if (route === "council" && isCouncil && !as) return council.fieldsView();
  if (route === "edit" && isCouncil && !as && /^\d{15,25}$/.test(arg ?? "")) return council.editView(arg);
  if (tierOnly) {
    if (route === "file" && /^\d{15,25}$/.test(arg ?? "")) return fileView(arg);
    if (me.canRoster) return rosterView();
    view.innerHTML = `<div class="panel"><h2>${esc(as.me.viewingAs.name)}</h2><p>Below the roster's tier, members see only their own file and the intake form; nothing of anyone else's. To see one of them exactly as they would, pick that member under View as.</p></div>`;
    return;
  }
  if ((route === "intake" || route === "profile") && as) return fileView(me.id);
  if (route === "file" && /^\d{15,25}$/.test(arg ?? "")) return fileView(arg);
  if (route === "intake") return intakeView();
  if (route === "profile") return profileView();
  return fileView(me.id);
}

document.getElementById("signout").onclick = () => { sessionStorage.removeItem("pw-as"); peopleCache = null; setSession(null); history.replaceState(null, "", location.pathname); render(); };
addEventListener("hashchange", () => {
  if (location.hash === "#login" && !session() && ready()) { history.replaceState(null, "", location.pathname + location.search); return login(); }
  if (!/access_token=|error=/.test(location.hash)) render();
});
(async () => {
  const h = await liveHook();
  if (h) config.webhook = h;
  if (ready()) mb = mailbox(config);
  if (mb && (await finishLogin())) { if (session()) render(); return; }
  // #login: the War map sent you here to log in with Discord
  if (location.hash === "#login") {
    if (session() && sessionStorage.getItem(RETURN)) { const back = sessionStorage.getItem(RETURN); sessionStorage.removeItem(RETURN); location.href = back; return; }
    history.replaceState(null, "", location.pathname + location.search);
    if (ready()) return login();
  }
  render();
})();
