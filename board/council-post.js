// The Council's posting tools on the board, each on its own tab: Notices, Orders for the scrolling bar and
// Announcements on the Notices page, Projects on Projects, Lore on Lore, Song of the Day on its page. Made
// and changed from here as the /site menu does in Discord. Signed in with the Personnel section's Discord
// login (personnel/connect.js); Core Systems checks the Council rank and posts them with its GitHub token.
// Everyone else sees nothing of this. Changes reach the board within seconds: the bar checks GitHub and says
// when it's live. Each form can show a preview, what was taken down lately can be put back, and anything not
// on Discord yet can be sent there (Core Systems remembers what it sent). Notices also has the Skin: how the whole
// site is dressed, for everyone, and Sections: which are online (both in hub/hub.js).
const BAR_ID = "council-post";
const DC_LAST = "cp-dc-channel"; // the channel Send to Discord used last, picked first next time
const tab = document.documentElement.dataset.tab ?? "";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const COLOR_NAMES = { none: "No colour", purple: "Purple", blue: "Blue", green: "Green", gold: "Gold", orange: "Orange", red: "Red", grey: "Grey" };
const FRONT_NAMES = { none: "No front colours", terminids: "Terminids", automatons: "Automatons", illuminate: "Illuminate" };
const KINDS = { notice: "Notice", order: "Order", announcement: "Announcement", project: "Project", lore: "Lore entry", song: "Song of the Day" };
const SKIN_NAMES = { ...FRONT_NAMES, none: "None", christmas: "Christmas", takeover: "Automaton Takeover", infestation: "Terminid Infestation", newyear: "New Year", blackout: "Blackout" };
const LOOK_NAMES = { none: "Normal", signal: "Green camera footage", horizon: "Black and white", candle: "One lit candle", terminal: "Green console", breach: "Red alert", halo: "Gold sigil", directive: "Trial directive", token: "Spectrum token", glyph: "Glyph band" };
const STATUS_NAMES = { active: "Active", ongoing: "Ongoing", planned: "Planned", paused: "On hold", done: "Done" };

let pw = null, data = null;

// Which tab is open: a tab's own page says so (data-tab); the main page switches tabs by its # (as the board does).
function openTab() {
  if (tab) return tab;
  const h = location.hash;
  if (h === "#songs") return "songs";
  if (/^#project(s|-\d+)$/.test(h)) return "projects";
  if (/^#lore(-\d+)?$/.test(h)) return "lore";
  if (h === "" || h === "#" || /^#post-\d+$/.test(h)) return "board";
  return "other"; // war, Null Route: no tools there
}
const TOOLS = { board: ["notice", "order", "announcement", "skin", "sections"], projects: ["project"], lore: ["lore"], songs: ["song"] };
const label = (k) => (k === "skin" ? "Skin" : k === "sections" ? "Sections" : k === "song" ? "Song of the Day" : k === "lore" ? "Lore" : `${KINDS[k]}s`);

async function start() {
  if (tab && !TOOLS[tab]) return; // only the Notices, Projects, Lore and Song of the Day pages have tools
  try { pw = await import("../personnel/connect.js"); } catch { return; }
  const bar = document.getElementById(BAR_ID);
  if (!bar) return;
  style();
  bar.onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) ({ skin: () => openSite("skin"), sections: () => openSite("sections") }[b.dataset.k] ?? (() => open(b.dataset.k)))(); if (e.target.closest("[data-reload]")) location.reload(); };
  draw();
  addEventListener("hashchange", draw);
  addEventListener("storage", (e) => { if (e.key === "pw-session") draw(); }); // signed in or out in another tab
}

// Only a signed-in Council member sees the bar, and only the open tab's tools.
function draw() {
  const bar = document.getElementById(BAR_ID);
  const kinds = TOOLS[openTab()];
  if (pw.session()?.me?.tier !== "council" || !kinds) { bar.hidden = true; bar.innerHTML = ""; return; }
  bar.innerHTML = `<span class="cp-k">// Council</span>${kinds.map((k) => `<button type="button" class="cp-btn" data-k="${k}">${label(k)}</button>`).join("")}<span class="cp-live" id="cp-live" aria-live="polite"></span>`;
  showLive();
  bar.hidden = false;
}

function style() {
  const css = `
#${BAR_ID} { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 14px; }
#${BAR_ID} .cp-k { font: 13px/1 var(--mono, monospace); letter-spacing: .14em; text-transform: uppercase; color: var(--muted, #8e9b96); margin-right: 4px; }
.cp-btn { padding: 9px 14px; background: transparent; border: 1px solid var(--rule-hi, #2a3a33); color: var(--green, #4ef08a); font: 600 12px/1 var(--mono, monospace); letter-spacing: .14em; text-transform: uppercase; cursor: pointer; }
.cp-btn:hover, .cp-btn:focus-visible { border-color: var(--green, #4ef08a); }
.cp-btn.main { background: var(--green, #4ef08a); color: #000; border-color: var(--green, #4ef08a); }
.cp-btn.bad { color: #ff6b6b; }
.cp-btn:disabled { opacity: .5; cursor: default; }
#cp-dlg { background: #000; color: var(--text, #e6ece9); border: 1px solid var(--rule-hi, #2a3a33); padding: 18px 20px; width: min(620px, 94vw); max-height: 88vh; overflow: auto; }
#cp-dlg::backdrop { background: rgba(0,0,0,.7); }
#cp-dlg h2 { margin: 0 0 4px; font-size: 22px; }
#cp-dlg .cp-note { color: var(--muted, #8e9b96); font-size: 14px; margin: 4px 0 12px; }
#cp-dlg label { display: block; margin: 10px 0 4px; font: 12px/1 var(--mono, monospace); letter-spacing: .12em; text-transform: uppercase; color: var(--muted, #8e9b96); }
#cp-dlg input, #cp-dlg textarea, #cp-dlg select { width: 100%; box-sizing: border-box; padding: 9px 10px; background: #020403; color: inherit; border: 1px solid var(--rule-hi, #2a3a33); font: 15px/1.4 inherit; }
#cp-dlg textarea { min-height: 120px; resize: vertical; }
#cp-dlg .cp-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 14px; }
#cp-dlg .cp-two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
#cp-dlg .cp-list { margin: 8px 0 16px; border-top: 1px solid var(--rule, #1c2622); }
#cp-dlg .cp-item { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--rule, #1c2622); }
#cp-dlg .cp-item > div { flex: 1; min-width: 0; }
#cp-dlg .cp-item b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#cp-dlg .cp-item small { color: var(--muted, #8e9b96); }
#cp-dlg .cp-msg { margin: 10px 0 0; font-size: 14px; }
#cp-dlg .cp-msg.ok { color: var(--green, #4ef08a); } #cp-dlg .cp-msg.bad { color: #ff6b6b; }
#${BAR_ID} .cp-live { font: 12px/1.3 var(--mono, monospace); letter-spacing: .08em; color: var(--muted, #8e9b96); }
#${BAR_ID} .cp-live.ok { color: var(--green, #4ef08a); }
#${BAR_ID} .cp-live button { background: none; border: 0; padding: 0 0 0 6px; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
#cp-dlg h3 { margin: 18px 0 4px; font: 12px/1 var(--mono, monospace); letter-spacing: .14em; text-transform: uppercase; color: var(--muted, #8e9b96); }
#cp-dlg .cp-prev { margin-top: 14px; padding: 12px; border: 1px dashed var(--rule-hi, #2a3a33); background: var(--bg, #050807); }
#cp-dlg .cp-prev > small { display: block; margin-bottom: 8px; font: 11px/1 var(--mono, monospace); letter-spacing: .14em; text-transform: uppercase; color: var(--muted, #8e9b96); }
#cp-dlg .cp-prev .notice { padding: 0; } #cp-dlg .cp-prev .wrap { padding: 0; max-width: none; }
#cp-dlg .cp-acts { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
#cp-dlg a.cp-btn { text-decoration: none; display: inline-block; }
#cp-dlg small.cp-on { color: #4ef08a; } #cp-dlg small.cp-off { color: #ffb22e; } /* always green and amber, whatever the skin */
#cp-dlg .cp-dc { color: var(--muted, #8e9b96); }
#cp-dlg .cp-dcpick { padding: 8px 0 12px; border-bottom: 1px solid var(--rule, #1c2622); }
#cp-dlg .cp-dcpick select { width: auto; flex: 1; min-width: 160px; }
@media (max-width: 560px) { #cp-dlg .cp-two { grid-template-columns: 1fr; } #cp-dlg .cp-item { flex-wrap: wrap; } }`;
  const el = document.createElement("style");
  el.textContent = css;
  document.head.append(el);
}

function dialog() {
  let d = document.getElementById("cp-dlg");
  if (!d) { d = document.createElement("dialog"); d.id = "cp-dlg"; document.body.append(d); }
  return d;
}

async function load(force = false) {
  if (data && !force) return data;
  return (data = await pw.ask("council.site"));
}

// The two switches for the whole site, one row each: its skin (the three factions colour the board; the rest dress
// every section), and which sections are online. Asked fresh each time, as someone may have changed them in Discord.
const SWITCHES = {
  skin: {
    what: "the skin", has: (all) => all.skins,
    note: (all) => `How the site looks, for everyone. On now: <b>${esc(SKIN_NAMES[all.skin] ?? all.skin)}</b>. While an active order has board colours of its own, the board shows those.`,
    rows: (all) => all.skins.map((s) => ({ id: s, name: SKIN_NAMES[s] ?? s, about: s === "none" ? "The site's usual green" : all.fronts?.includes(s) ? "Colours the board" : "Dresses the whole site", on: s === all.skin, button: s === all.skin ? null : "Use" })),
    ask: (row) => ["council.site.skin", { skin: row.id }],
    keep: (all, r) => { all.skin = r.skin; },
    live: (row, r) => ({ file: "skin.json", is: (x) => (x.skin ?? "none") === r.skin, what: `Skin: ${row.name}` })
  },
  sections: {
    what: "sections", has: (all) => all.sections,
    note: () => "Take a section off the site for a while. Its page says it's offline, it comes off the bar, and the home page marks it. Only the page closes: the war itself goes on, and the Council can still open it. Notices and Personnel always stay on.",
    rows: (all) => all.sections.map((s) => ({ ...s, about: s.online ? "Online" : "Offline", on: s.online, button: s.online ? "Take offline" : "Put online" })),
    ask: (row) => ["council.site.section", { id: row.id, online: !row.online }],
    keep: (all, r) => { all.sections = r.sections; },
    live: (row, r) => ({ file: "sections.json", is: (x) => (x.offline ?? []).includes(row.id) === row.online, what: `${row.name}: ${row.online ? "offline" : "online"}` })
  }
};
async function openSite(kind, saved = false) {
  const d = dialog(), sw = SWITCHES[kind], close = `<button type="button" class="cp-btn" data-close>Close</button>`;
  const show = (html) => { d.innerHTML = html; const b = d.querySelector("[data-close]"); if (b) b.onclick = () => d.close(); };
  if (!saved) show(`<p class="cp-note">Opening…</p>`);
  if (!d.open) d.showModal();
  let all;
  try { all = await load(!saved); } catch (e) { return show(`<p class="cp-msg bad">${esc(e.message)}</p><div class="cp-row">${close}</div>`); }
  if (!sw.has(all)) // Core Systems hasn't learned this one yet
    return show(`<p class="cp-msg bad">Core Systems needs an update before ${sw.what} can be changed from here.${kind === "skin" ? " Use /site in Discord for now." : ""}</p><div class="cp-row">${close}</div>`);
  const rows = sw.rows(all);
  show(`<h2>${label(kind)}</h2><p class="cp-note">${sw.note(all)}</p>
    <div class="cp-list">${rows.map((r, i) => `<div class="cp-item"><div><b>${esc(r.name)}</b><small${r.on ? ' class="cp-on"' : r.about === "Offline" ? ' class="cp-off"' : ""}>${esc(r.about)}</small></div>${r.button ? `<button type="button" class="cp-btn${r.button === "Take offline" ? " bad" : ""}" data-row="${i}" aria-label="${esc(`${r.button}: ${r.name}`)}">${r.button}</button>` : `<span class="cp-dc">On now</span>`}</div>`).join("")}</div>
    <p class="cp-msg ok" id="cp-msg" aria-live="polite">${saved ? "Saved. The site changes in a minute or two." : ""}</p><div class="cp-row">${close}</div>`);
  const say = (t, ok) => { const m = d.querySelector("#cp-msg"); m.textContent = t; m.className = `cp-msg ${ok ? "ok" : "bad"}`; };
  const buttons = [...d.querySelectorAll("[data-row]")];
  for (const b of buttons) b.onclick = async () => {
    const row = rows[b.dataset.row];
    for (const x of buttons) x.disabled = true;
    say("Sending…", true);
    try {
      const r = await pw.ask(...sw.ask(row));
      sw.keep(all, r); // Core Systems' answer: GitHub's own list can lag a moment behind
      watch({ ...sw.live(row, r), t0: Date.now() });
      openSite(kind, true);
    } catch (e) { for (const x of buttons) x.disabled = false; say(e.message, false); }
  };
}

// the dialog for one kind: what's up now (edit / take down), and the form for a new one or the one being edited
async function open(kind, editing = null, msg = null) {
  const d = dialog();
  if (!d.open) d.showModal();
  if (!data) d.innerHTML = `<p class="cp-note">Opening…</p>`;
  let all;
  try { all = await load(); } catch (e) { d.innerHTML = `<p class="cp-msg bad">${esc(e.message)}</p><div class="cp-row"><button type="button" class="cp-btn" data-close>Close</button></div>`; d.querySelector("[data-close]").onclick = () => d.close(); return; }
  const items = kind === "notice" ? all.notices : kind === "order" ? all.orders : kind === "project" ? (all.projects ?? []) : kind === "announcement" ? (all.announcements ?? []) : kind === "lore" ? all.lore : all.songs;
  if (!items) { // Core Systems hasn't learned this one yet
    d.innerHTML = `<p class="cp-msg bad">Core Systems needs an update before ${esc(label(kind))} can be changed from here. Use /site in Discord for now.</p><div class="cp-row"><button type="button" class="cp-btn" data-close>Close</button></div>`;
    d.querySelector("[data-close]").onclick = () => d.close();
    return;
  }
  const cur = editing != null ? items.find((x) => String(x.id) === String(editing)) : null;
  const line = (x) => kind === "lore" ? `<b>${esc(x.title)}</b><small>${esc(x.body.replace(/\s+/g, " ").slice(0, 70))}</small>`
    : kind === "announcement" ? `<b>${esc(x.title)}</b><small>${esc(x.date || x.at || "")}${x.look && x.look !== "none" ? ` · ${esc(LOOK_NAMES[x.look] ?? x.look)}` : x.color && x.color !== "none" ? ` · ${esc(COLOR_NAMES[x.color] ?? x.color)}` : ""}</small>`
    : kind === "project" ? `<b>${esc(x.title)}</b><small>${esc(STATUS_NAMES[x.status] ?? x.status)}${x.tool ? (x.status === "done" ? " · on Tools" : " · Tools when done") : ""}${x.due ? ` · due ${esc(new Date(x.due + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }))}` : ""}</small>`
    : kind === "notice" ? `<b>${esc(x.body.split("\n")[0])}</b><small>${esc(COLOR_NAMES[x.color] ?? x.color)} · ${esc(x.at ?? "")}</small>`
    : kind === "order" ? `<b>${esc(x.title)}</b><small>${x.status === "paused" ? "On hold" : "Active"}${x.due ? ` · due ${esc(x.due.length > 10 ? new Date(x.due.replace("Z", ":00Z")).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : new Date(x.due + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }))}` : ""}${x.front !== "none" ? ` · ${esc(FRONT_NAMES[x.front] ?? x.front)}` : ""}</small>`
    : `<b>${esc(x.title)} · ${esc(x.artist)}</b><small>${esc(x.date)}${x.caption ? ` · ${esc(x.caption.slice(0, 60))}` : ""}</small>`;
  const opts = (list, names, sel) => list.map((v) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(names[v] ?? v)}</option>`).join("");
  // a deadline: a day, or a day and a time (the time is in this device's clock and saved as UTC)
  const dueDay = cur?.due ? (cur.due.length > 10 ? localParts(cur.due).day : cur.due) : "";
  const dueTime = cur?.due?.length > 10 ? localParts(cur.due).time : "";
  const form = kind === "lore"
    ? `<label for="cp-title">Title</label><input id="cp-title" maxlength="200" value="${esc(cur?.title ?? "")}" required>
       <label for="cp-body">Entry</label><textarea id="cp-body" maxlength="1500" style="min-height:160px">${esc(cur?.body ?? "")}</textarea>`
    : kind === "announcement"
    ? `<label for="cp-title">Title</label><input id="cp-title" maxlength="200" value="${esc(cur?.title ?? "")}" required>
       <label for="cp-body">Message (optional)</label><textarea id="cp-body" maxlength="1500" style="min-height:120px">${esc(cur?.body ?? "")}</textarea>
       <div class="cp-two"><div><label for="cp-color">Colour</label><select id="cp-color">${opts(all.colors, COLOR_NAMES, cur?.color ?? "none")}</select></div><div><label for="cp-look">Look</label><select id="cp-look">${opts(all.looks ?? ["none"], LOOK_NAMES, cur?.look ?? "none")}</select></div></div>
       <label for="cp-date">Date shown (optional: empty is the day it's posted)</label><input id="cp-date" type="date" value="${esc(cur?.date ?? "")}">`
    : kind === "project"
    ? `<label for="cp-title">Project</label><input id="cp-title" maxlength="200" value="${esc(cur?.title ?? "")}" placeholder="e.g. Rebuild the archive" required>
       <label for="cp-body">Details (optional)</label><textarea id="cp-body" maxlength="1500" style="min-height:110px">${esc(cur?.body ?? "")}</textarea>
       <div class="cp-two"><div><label for="cp-status">Status</label><select id="cp-status">${opts(Object.keys(STATUS_NAMES), STATUS_NAMES, cur?.status ?? "active")}</select></div><div><label for="cp-day">Due (optional)</label><input id="cp-day" type="date" value="${esc(cur?.due ?? "")}"></div></div>
       <div class="cp-two"><div><label for="cp-tool">When it's done</label><select id="cp-tool">${opts(["no", "yes"], { no: "Fold away on Projects", yes: "Show on Tools" }, cur?.tool ? "yes" : "no")}</select></div><div><label for="cp-updated">Last updated (optional)</label><input id="cp-updated" type="date" value="${esc(cur?.updated ?? "")}"></div></div>`
    : kind === "notice"
    ? `<label for="cp-body">Notice</label><textarea id="cp-body" maxlength="1500" required>${esc(cur?.body ?? "")}</textarea>
       <label for="cp-color">Colour</label><select id="cp-color">${opts(all.colors, COLOR_NAMES, cur?.color ?? "none")}</select>`
    : kind === "order"
    ? `<label for="cp-title">Order</label><input id="cp-title" maxlength="200" value="${esc(cur?.title ?? "")}" placeholder="e.g. Hold the line" required>
       <label for="cp-body">Details (optional)</label><textarea id="cp-body" maxlength="1500" style="min-height:80px">${esc(cur?.body ?? "")}</textarea>
       <div class="cp-two"><div><label for="cp-day">Deadline (optional)</label><input id="cp-day" type="date" value="${esc(dueDay)}"></div><div><label for="cp-time">Time (optional)</label><input id="cp-time" type="time" value="${esc(dueTime)}"></div></div>
       <div class="cp-two"><div><label for="cp-front">Board colours</label><select id="cp-front">${opts(all.fronts, FRONT_NAMES, cur?.front ?? "none")}</select></div><div><label for="cp-color">Bar colour</label><select id="cp-color">${opts(all.colors, COLOR_NAMES, cur?.color ?? "none")}</select></div></div>
       <label for="cp-status">Status</label><select id="cp-status"><option value="active"${cur?.status !== "paused" ? " selected" : ""}>Active: in the bar</option><option value="paused"${cur?.status === "paused" ? " selected" : ""}>On hold: out of the bar for now</option></select>`
    : `<label for="cp-link">YouTube link</label><input id="cp-link" maxlength="300" value="${esc(cur?.link ?? "")}" placeholder="https://youtu.be/…" required>
       ${cur ? `<div class="cp-two"><div><label for="cp-stitle">Title</label><input id="cp-stitle" maxlength="200" value="${esc(cur.title)}"></div><div><label for="cp-artist">Artist</label><input id="cp-artist" maxlength="200" value="${esc(cur.artist)}"></div></div>` : `<p class="cp-note">The title and artist come from YouTube.</p>`}
       <label for="cp-caption">Caption (optional)</label><textarea id="cp-caption" maxlength="1000" style="min-height:70px">${esc(cur?.caption ?? "")}</textarea>`;
  // on Discord already (a link to it), or a Send to Discord button when Core Systems has channels it can post in
  const dc = (x) => x.discord ? `<a class="cp-btn cp-dc" href="${esc(x.discord)}" target="_blank" rel="noopener noreferrer" title="Open it in Discord">On Discord ↗</a>`
    : all.channels?.length ? `<button type="button" class="cp-btn" data-dc="${esc(x.id)}">Send to Discord</button>` : "";
  const listHtml = `${items.length ? `<div class="cp-list">${items.map((x) => `<div class="cp-item" data-item="${esc(x.id)}"><div>${line(x)}</div><span class="cp-acts">${dc(x)}<button type="button" class="cp-btn" data-edit="${esc(x.id)}">Edit</button><button type="button" class="cp-btn bad" data-rm="${esc(x.id)}">Take down</button></span></div>`).join("")}</div>` : `<p class="cp-note">${kind === "song" ? "No songs yet." : `None up right now.`}</p>`}`;
  const gone = (all.removed ?? []).filter((x) => x.kind === kind);
  const goneHtml = gone.length ? `<h3>Taken down lately</h3><div class="cp-list">${gone.map((x) => `<div class="cp-item"><div><b>${esc(x.title)}</b><small>by ${esc(x.by)} · ${esc(new Date(x.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</small></div><button type="button" class="cp-btn" data-back="${esc(x.id)}">Put back</button></div>`).join("")}</div>` : "";
  const formHtml = `<h2 style="font-size:18px;margin-top:6px">${cur ? `Edit` : kind === "song" ? "Today's song" : `New ${KINDS[kind].toLowerCase()}`}</h2>
    <form id="cp-form">${form}
      <div class="cp-row"><button type="submit" class="cp-btn main">${cur ? "Save changes" : kind === "song" ? "Add" : "Post"}</button>${kind === "song" ? "" : `<button type="button" class="cp-btn" data-prev aria-expanded="false">Preview</button>`}${cur ? `<button type="button" class="cp-btn" data-new>Cancel edit</button>` : ""}<button type="button" class="cp-btn" data-close>Close</button></div>
      <p class="cp-msg${msg ? ` ${msg[1] ? "ok" : "bad"}` : ""}" id="cp-msg">${msg ? esc(msg[0]) : ""}</p>
      <div class="cp-prev" id="cp-prev" hidden></div>
    </form>`;
  d.innerHTML = `<h2>${esc(KINDS[kind])}${kind === "song" ? "" : "s"}</h2>
    <p class="cp-note">${kind === "announcement" ? "Announcements are listed under the notice. A Look other than Normal replaces the colour." : kind === "lore" ? "Entries go on the Lore tab, oldest first." : kind === "project" ? "Projects go on the Projects tab; Ongoing ones always stay there, and Done ones fold away at the bottom or move to Tools." : kind === "order" ? "Orders here go in the board's scrolling bar. The /a Order from CCN is separate and shows there by itself." : kind === "song" ? "Adding one makes it today's song." : "The banner at the top of the board."} Changes reach the board within seconds; the Council bar says when they're live.</p>
    ${kind === "song" ? formHtml + `<h2 style="font-size:18px;margin-top:18px">Songs</h2>` + listHtml : listHtml + formHtml + goneHtml}`;
  if (kind === "song") d.scrollTop = 0; // the form is at the top: editing a song lower down jumps back up to it
  const say = (t, ok) => { const m = d.querySelector("#cp-msg"); m.textContent = t; m.className = `cp-msg ${ok ? "ok" : "bad"}`; };
  d.querySelector("[data-close]").onclick = () => d.close();
  d.querySelector("[data-new]")?.addEventListener("click", () => open(kind));
  for (const b of d.querySelectorAll("[data-edit]")) b.onclick = () => open(kind, b.dataset.edit);
  for (const b of d.querySelectorAll("[data-rm]")) b.onclick = async () => {
    const x = items.find((i) => String(i.id) === b.dataset.rm);
    if (!confirm(`Take this down from the board?\n\n${kind === "notice" ? x.body.slice(0, 120) : x.title}`)) return;
    b.disabled = true;
    const t0 = Date.now();
    try { await pw.ask("council.site.remove", { kind, id: x.id }); await load(true); open(kind, null, ["Taken down.", true]); watch(kind === "song" ? { song: x.id, present: false, t0, what: "Taken down" } : { id: x.id, present: false, t0, what: "Taken down" }); }
    catch (e) { b.disabled = false; say(e.message, false); }
  };
  // Send to Discord: pick a channel (the last one used is picked already), then send
  for (const b of d.querySelectorAll("[data-dc]")) b.onclick = () => {
    const x = items.find((i) => String(i.id) === b.dataset.dc), row = b.closest(".cp-item");
    let last = ""; try { last = localStorage.getItem(DC_LAST) ?? ""; } catch { /* storage blocked */ }
    const groups = [...new Set(all.channels.map((c) => c.group))];
    const options = groups.map((g) => { const list = all.channels.filter((c) => c.group === g).map((c) => `<option value="${esc(c.id)}"${c.id === last ? " selected" : ""}># ${esc(c.name)}</option>`).join("");
      return g ? `<optgroup label="${esc(g)}">${list}</optgroup>` : list; }).join("");
    const pick = document.createElement("div");
    pick.className = "cp-dcpick";
    pick.innerHTML = `<label for="cp-dc-ch">Send to which channel? Nobody gets pinged.</label><div class="cp-row" style="margin-top:4px"><select id="cp-dc-ch">${options}</select><button type="button" class="cp-btn main" data-dc-go>Send</button><button type="button" class="cp-btn" data-dc-no>Cancel</button></div>`;
    row.after(pick);
    b.disabled = true;
    pick.querySelector("[data-dc-no]").onclick = () => { pick.remove(); b.disabled = false; };
    pick.querySelector("[data-dc-go]").onclick = async (e) => {
      const channel = pick.querySelector("select").value;
      e.target.disabled = true; e.target.textContent = "Sending…";
      try {
        await pw.ask("council.site.discord", { kind, id: x.id, channel });
        try { localStorage.setItem(DC_LAST, channel); } catch { /* storage blocked */ }
        await load(true);
        open(kind, null, [`Sent to #${all.channels.find((c) => c.id === channel)?.name ?? "the channel"}.`, true]);
      } catch (err) { e.target.disabled = false; e.target.textContent = "Send"; say(err.message, false); }
    };
  };
  for (const b of d.querySelectorAll("[data-back]")) b.onclick = async () => {
    b.disabled = true;
    const t0 = Date.now();
    try { await pw.ask("council.site.restore", { id: Number(b.dataset.back) }); await load(true); open(kind, null, ["Put back.", true]); watch({ id: Number(b.dataset.back), present: true, t0, what: "Put back" }); }
    catch (e) { b.disabled = false; say(e.message, false); }
  };
  // the preview: drawn as the board draws it, and kept up to date while typing
  const prevBox = d.querySelector("#cp-prev"), prevBtn = d.querySelector("[data-prev]");
  const drawPrev = () => { if (!prevBox.hidden) prevBox.innerHTML = `<small>Preview: close to how it'll look</small>${preview(kind, (id) => d.querySelector(`#${id}`)?.value ?? "")}`; };
  prevBtn?.addEventListener("click", () => { prevBox.hidden = !prevBox.hidden; prevBtn.setAttribute("aria-expanded", String(!prevBox.hidden)); prevBtn.textContent = prevBox.hidden ? "Preview" : "Hide preview"; drawPrev(); if (!prevBox.hidden) prevBox.scrollIntoView({ block: "nearest" }); });
  d.querySelector("#cp-form").addEventListener("input", drawPrev);
  d.querySelector("#cp-form").addEventListener("change", drawPrev);
  d.querySelector("#cp-form").onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => d.querySelector(`#${id}`)?.value ?? "";
    const req = { kind, ...(cur ? { id: cur.id } : {}) };
    if (kind === "notice") Object.assign(req, { body: v("cp-body"), color: v("cp-color") });
    else if (kind === "announcement") Object.assign(req, { title: v("cp-title"), body: v("cp-body"), color: v("cp-color"), look: v("cp-look"), date: v("cp-date") });
    else if (kind === "lore") Object.assign(req, { title: v("cp-title"), body: v("cp-body") });
    else if (kind === "project") Object.assign(req, { title: v("cp-title"), body: v("cp-body"), status: v("cp-status"), due: v("cp-day"), tool: v("cp-tool") === "yes", updated: v("cp-updated") });
    else if (kind === "order") {
      const day = v("cp-day"), time = v("cp-time");
      if (time && !day) return say("Pick a day for the deadline, or clear the time.", false);
      const due = day ? (time ? new Date(`${day}T${time}`).toISOString().slice(0, 16) + "Z" : day) : "";
      Object.assign(req, { title: v("cp-title"), body: v("cp-body"), due, front: v("cp-front"), color: v("cp-color"), status: v("cp-status") });
    } else Object.assign(req, { link: v("cp-link"), caption: v("cp-caption"), ...(cur ? { title: v("cp-stitle"), artist: v("cp-artist") } : {}) });
    const btn = e.submitter ?? d.querySelector('#cp-form [type="submit"]');
    btn.disabled = true; say("Sending…", true);
    const t0 = Date.now();
    try {
      const r = await pw.ask("council.site.save", req);
      watch(kind === "song" ? { song: r.id ?? cur?.id ?? null, present: true, t0, what: cur ? "Saved" : "Added" } : { id: r.id ?? cur?.id, present: true, t0, what: cur ? "Saved" : "Posted" });
      await load(true);
      open(kind, null, [kind === "song" ? `Added: ${r.title} by ${r.artist}.` : `${cur ? "Saved" : "Posted"}.`, true]);
    } catch (err) {
      btn.disabled = false;
      say(/too (long|big)|doesn't fit|fit in/i.test(err.message) ? "That's too long to send from the page. Shorten it, or post it with /site in Discord." : err.message, false);
    }
  };
}

// ---- "Is it live yet?" ------------------------------------------------------------------------------------
// The board shows what GitHub has as soon as it's opened (it asks what changed since its saved copy), so a
// change is live once GitHub shows it: asked a few times, quickly at first. GitHub allows 60 questions an
// hour per visitor; if it says no, the saved copy (data/board.json) is checked instead, as before.
let live = null; // { text, ok }
function showLive() {
  const el = document.getElementById("cp-live");
  if (!el || !live) return;
  el.className = `cp-live${live.ok ? " ok" : ""}`;
  el.innerHTML = esc(live.text) + (live.ok ? `<button type="button" data-reload>Reload to see it</button>` : "");
}
let watching = 0;
async function watch({ id = null, song = null, file = null, is, present, t0, what }) {
  const mine = ++watching, until = Date.now() + 8 * 60000;
  live = { text: `${what}. Checking the board…`, ok: false }; showLive();
  const waits = [1500, 3000, 5000, 10000, 15000, 20000, 30000];
  for (let k = 0; Date.now() < until && mine === watching; k++) {
    await new Promise((r) => setTimeout(r, waits[k] ?? 30000));
    try {
      if (file) { // the skin and the sections are live once the site's job has saved and published them
        const res = await fetch(new URL(`data/${file}`, location.href), { cache: "no-store" });
        if (!res.ok || !is(await res.json())) continue;
        if (mine === watching) { live = { text: `${what} is live ✓`, ok: true }; showLive(); }
        return;
      }
      let issues = null;
      const api = await fetch(`https://api.github.com/repos/RemnantActual/RemnantDivision/issues?state=open&creator=RemnantActual&per_page=100`, { cache: "no-store" }).catch(() => null);
      if (api?.ok) issues = (await api.json()).map((i) => ({ number: i.number, title: i.title, body: i.body ?? "" }));
      else {
        const res = await fetch(new URL("data/board.json", location.href), { cache: "no-store" });
        if (!res.ok) continue;
        const saved = await res.json();
        if (new Date(saved.at).getTime() < t0) continue; // not written since the change
        issues = saved.issues ?? [];
      }
      const shown = song != null
        ? issues.some((i) => /^Songs \d{4}$/.test(i.title) && i.body.includes(JSON.stringify(String(song))))
        : id != null ? issues.some((i) => i.number === Number(id)) : present;
      if ((song == null && id == null) || shown === present) {
        if (mine === watching) { live = { text: `${what}: ${present ? "live on" : "gone from"} the board ✓`, ok: true }; showLive(); }
        return;
      }
    } catch { /* try again */ }
  }
  if (mine === watching) { live = { text: `${what}. Still not on the board: GitHub can be slow, check again in a few minutes.`, ok: false }; showLive(); }
}

// ---- Preview ----------------------------------------------------------------------------------------------
// Discord-style text as GitHub shows it on the board: headings, bold, italics, underline, strike, code,
// lists, quotes, links and line breaks. Close, not exact: GitHub has the last word.
function md(text) {
  const inline = (t) => esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<strong>$1</strong>")
    .replace(/__(?=\S)(.+?)(?<=\S)__/g, "<ins>$1</ins>")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "<del>$1</del>")
    .replace(/(^|[^*\w])[*_](?=\S)(.+?)(?<=\S)[*_](?![*\w])/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const out = [];
  let para = [], list = null;
  const flush = () => { if (para.length) out.push(`<p>${para.join("<br>")}</p>`); para = []; if (list) { out.push(`<ul>${list.join("")}</ul>`); list = null; } };
  for (const raw of String(text).replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,3}) (.+)$/))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if ((m = line.match(/^-# (.+)$/))) { flush(); out.push(`<p><sub>${inline(m[1])}</sub></p>`); continue; }
    if ((m = line.match(/^> ?(.*)$/))) { flush(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
    if ((m = line.match(/^\s*[-*] (.+)$/))) { if (para.length) { out.push(`<p>${para.join("<br>")}</p>`); para = []; } (list ??= []).push(`<li>${inline(m[1])}</li>`); continue; }
    if (list) flush();
    para.push(inline(line));
  }
  flush();
  return out.join("");
}
function preview(kind, v) {
  const color = v("cp-color"), body = md(v("cp-body"));
  const today = new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  if (kind === "notice") return `<div class="notice"><div class="wrap"><div class="hud"><div class="panel ${color === "none" ? "" : esc(color)}"><div class="head"><h2>Notice</h2><time>${today}</time></div><div class="body">${body || "<p>…</p>"}</div></div></div></div></div>`;
  if (kind === "announcement") {
    const look = v("cp-look"), date = v("cp-date") ? new Date(v("cp-date") + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : today;
    return `<article class="${look !== "none" ? esc(look) : `hud ${color === "none" ? "" : esc(color)}`}"><div class="${look !== "none" || color === "none" ? "" : `tint ${esc(color)}`}"><h2>${esc(v("cp-title") || "Title")}</h2><span class="stamp">${date}</span></div>${body ? `<div class="body">${body}</div>` : ""}</article>`;
  }
  if (kind === "project") {
    const st = v("cp-status"), due = v("cp-day"), up = v("cp-updated");
    return `<div class="hud"><details class="job" open><summary><h3>${esc(v("cp-title") || "Project")}</h3><span class="state"><b class="${esc(st)}">${esc(STATUS_NAMES[st] ?? st)}</b>${due && st !== "done" ? ` · Due ${new Date(due + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long" })}` : ""}${up ? ` · Last updated ${new Date(up + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : ""}</span></summary>${body ? `<div class="body">${body}</div>` : ""}</details></div>`;
  }
  if (kind === "lore") return `<details class="lore" open><summary>${esc(v("cp-title") || "Title")}</summary><div class="body">${body}</div></details>`;
  // an order: its line in the scrolling bar, then its details
  return `<p style="font:13px/1.4 var(--mono, monospace);letter-spacing:.1em;text-transform:uppercase;margin:0 0 8px">// Active order: ${esc(v("cp-title") || "Order")}</p>${body ? `<div class="body">${body}</div>` : ""}`;
}

// "2026-12-31T20:00Z" as this device's day and time, for the date and time boxes
function localParts(iso) {
  const t = new Date(iso.length === 17 ? iso.replace("Z", ":00Z") : iso);
  const p = (n) => String(n).padStart(2, "0");
  return { day: `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`, time: `${p(t.getHours())}:${p(t.getMinutes())}` };
}

start();
