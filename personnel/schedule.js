// Personnel's Schedule tab: when members are free, hour by hour, for the next two weeks.
//   #schedule        the group view: a heat map in your own time, the best times, who's free when
//   #schedule/mine   your own: time zone, usual week, and the next two weeks date by date
// Core Systems keeps each member's hours in their own time zone and hands the group view over in UTC
// (lib/personnel/schedule.js), so everything here is shown on the viewer's clock.

const DAYNAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOUR = 3600000;
const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const getBit = (hex, i) => (parseInt(hex[i >> 2], 16) >> (3 - (i & 3))) & 1;
const toHex = (bits) => {
  let s = "";
  for (let i = 0; i < bits.length; i += 4) s += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | (bits[i + 3] | 0)).toString(16);
  return s;
};
const bitsOf = (hex, n) => Array.from({ length: n }, (_, i) => getBit(hex, i));
const hourLabel = (h) => (h % 12 || 12) + (h < 12 ? "a" : "p");
const timeIn = (tz, ms = Date.now(), opts = {}) => new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit", ...opts }).format(ms);
const city = (tz) => tz.split("/").pop().replace(/_/g, " ");
const nameOf = (tz, style) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: style }).formatToParts(0).find((p) => p.type === "timeZoneName")?.value; } catch { return null; } };
// "Eastern Time", "Central European Time"; a city for zones that only have an offset for a name
function zoneName(tz) {
  if (tz === "UTC" || tz === "Etc/UTC") return "UTC";
  const n = nameOf(tz, "longGeneric");
  return n && !/^GMT[+-]/.test(n) ? n : `${city(tz)} time`;
}
// short, for lists: "ET", "PT"; otherwise the city
const zoneShort = (tz) => { const n = nameOf(tz, "shortGeneric"); return n && !/^GMT/.test(n) ? n : city(tz); };
const offsetOf = (tz) => (nameOf(tz, "shortOffset") ?? "").replace("GMT", "UTC").replace(/^UTC$/, "UTC+0");

// The picker: the common zones by name, then every other zone as "name (city)".
const COMMON = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu",
  "America/Halifax", "America/St_Johns", "America/Mexico_City", "America/Sao_Paulo", "Europe/London", "Europe/Berlin", "Europe/Athens", "Europe/Moscow",
  "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Bangkok", "Asia/Shanghai", "Asia/Tokyo", "Australia/Perth", "Australia/Adelaide",
  "Australia/Sydney", "Pacific/Auckland", "UTC"];
function zoneOptions(selected) {
  let all;
  try { all = Intl.supportedValuesOf("timeZone"); } catch { all = COMMON; }
  const opt = (tz, label) => `<option value="${tz}"${tz === selected ? " selected" : ""}>${label}</option>`;
  const common = COMMON.filter((tz) => nameOf(tz, "short") !== null);
  const label = (tz) => `${zoneName(tz)} (${city(tz)}) · ${offsetOf(tz)}`;
  const rest = all.filter((tz) => !common.includes(tz)).map((tz) => [tz, label(tz)]).sort((a, b) => a[1].localeCompare(b[1]));
  const extra = selected && !common.includes(selected) && !all.includes(selected) ? opt(selected, label(selected)) : "";
  return `<optgroup label="Common">${common.map((tz) => opt(tz, `${zoneName(tz)} (${city(tz)}) · ${offsetOf(tz)}`)).join("")}</optgroup>
    <optgroup label="Everywhere else">${rest.map(([tz, l]) => opt(tz, l)).join("")}${extra}</optgroup>`;
}
// the browser's zone, or the common zone with the same name and clock (so "America/Detroit" shows as Eastern Time)
function suggested() {
  const tz = myZone();
  return COMMON.find((c) => zoneName(c) === zoneName(tz) && offsetOf(c) === offsetOf(tz)) ?? tz;
}

// "YYYY-MM-DD" plus n days, and its weekday (0 = Monday).
const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const weekdayOf = (date) => (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
const dateLabel = (date) => new Date(date + "T12:00:00Z").toLocaleDateString(undefined, { weekday: "short", day: "numeric", timeZone: "UTC" });

// One stroke at a time, page-wide: lifting the pointer anywhere ends it.
let stroke = null;
addEventListener("pointerup", () => stroke?.());
addEventListener("pointercancel", () => stroke?.());

// A grid of hour cells painted by click-and-drag (mouse, pen or finger). rows: [{ key, label, bits[24], sub? }]
// onChange(key, bits) after each stroke.
function paintGrid(el, rows, onChange, { head = true, after = () => "" } = {}) {
  el.classList.add("hours", "paint");
  el.innerHTML = (head ? `<div class="hrow head"><span></span>${Array.from({ length: 24 }, (_, h) => `<i>${h % 3 ? "" : hourLabel(h)}</i>`).join("")}</div>` : "") +
    rows.map((r) => `<div class="hrow${r.cls ? " " + r.cls : ""}" data-k="${r.key}"><span>${r.label}${r.sub ?? ""}</span>${r.bits.map((b, h) => `<b data-h="${h}" class="${b ? "on" : ""}" title="${hourLabel(h)}–${hourLabel((h + 1) % 24)}"></b>`).join("")}</div>${after(r)}`).join("");
  // A stroke fills the rectangle between the cell it started on and the one under the pointer now,
  // so a quick drag can't skip cells, and several days' evenings take one drag.
  let mode = null, start = null, before = null, touched = new Set();
  const cellAt = (x, y) => { const c = document.elementFromPoint(x, y); return c?.matches?.(".paint b[data-h]") && el.contains(c) ? c : null; };
  const pos = (c) => ({ r: rows.findIndex((x) => x.key === c.parentElement.dataset.k), h: Number(c.dataset.h) });
  const paint = (to) => {
    const r0 = Math.min(start.r, to.r), r1 = Math.max(start.r, to.r), h0 = Math.min(start.h, to.h), h1 = Math.max(start.h, to.h);
    rows.forEach((row, r) => {
      const cells = el.querySelectorAll(`.hrow[data-k="${row.key}"] b`);
      for (let h = 0; h < 24; h++) {
        const inside = r >= r0 && r <= r1 && h >= h0 && h <= h1;
        const v = inside ? mode : before[r][h];
        if (row.bits[h] !== v) { row.bits[h] = v; cells[h].classList.toggle("on", Boolean(v)); }
      }
      if (r >= r0 && r <= r1) touched.add(row.key);
    });
  };
  el.onpointerdown = (e) => {
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    e.preventDefault();
    mode = c.classList.contains("on") ? 0 : 1;
    start = pos(c);
    before = rows.map((r) => r.bits.slice());
    touched = new Set();
    paint(start);
    stroke = end;
  };
  el.onpointermove = (e) => { if (mode !== null) { const c = cellAt(e.clientX, e.clientY); if (c) paint(pos(c)); } };
  function end() { stroke = null; if (mode === null) return; mode = null; for (const k of touched) if (rows.find((x) => x.key === k).bits.some((v, h) => v !== before[rows.findIndex((x) => x.key === k)][h])) onChange(k, rows.find((x) => x.key === k).bits); }
}

// Hours or notes that haven't reached Core Systems yet: the browser asks before the page is closed.
let unsaved = false;
addEventListener("beforeunload", (e) => { if (unsaved) e.preventDefault(); });

export function scheduleViews({ ask, esc, say, view, loading, failed, session }) {
  const subtabs = (on) => document.body.classList.contains("viewing-as") ? "" : `<div class="row subtabs"><a class="btn${on === "group" ? " main" : ""}" href="#schedule">Group</a><a class="btn${on === "mine" ? " main" : ""}" href="#schedule/mine">My availability</a></div>`;

  // ---------- the group ----------
  // Day cards first (each day's best stretch, in plain words), or the full grid; the choice is kept
  const MODE = "pw-sched-mode";
  const savedMode = () => { try { return localStorage.getItem(MODE) === "grid" ? "grid" : "days"; } catch { return "days"; } };
  let turn = 0; // only the newest pick of Days or Who is drawn, however the answers come back
  async function groupView(state = { days: 7, len: 2, tier: "", mode: savedMode() }) {
    const my = ++turn;
    loading("Opening the schedule");
    // the viewer's days, midnight to midnight, as UTC hours (an hour early, for zones on the half hour)
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const cells = [];
    for (let d = 0; d < state.days; d++) for (let h = 0; h < 24; h++) {
      const t = new Date(midnight); t.setDate(t.getDate() + d); t.setHours(h);
      if (t.getHours() !== h) continue; // the hour daylight saving skips
      cells.push({ d, h, ms: t.getTime() });
    }
    const from = Math.floor(midnight.getTime() / HOUR) * HOUR - HOUR;
    const hours = Math.ceil((cells.at(-1).ms - from) / HOUR) + 1;
    let r;
    try { r = await ask("avail.group", { from, hours }); } catch (e) { return my === turn ? failed(e) : undefined; }
    if (my !== turn) return;
    // "Who" is a group, or one person ("p:<id>") who has filled theirs in
    let person = state.tier.startsWith("p:") ? r.people.find((p) => p.id === state.tier.slice(2)) ?? null : null;
    if (state.tier.startsWith("p:") && !person) state = { ...state, tier: "" };
    const people = person ? [person] : r.people.filter((p) => !state.tier || p.tier === state.tier || (state.tier === "trustedFew" && p.tier === "council"));
    const free = new Map(people.map((p) => [p.id, bitsOf(p.free, r.hours)]));
    const at = (c) => Math.floor((c.ms - r.from) / HOUR);
    const freeAt = (i) => people.filter((p) => free.get(p.id)[i]);
    const counts = cells.map((c) => freeAt(at(c)).length);
    const max = Math.max(1, ...counts);

    // the best windows: `len` hours in a row with the most people free for all of them
    const best = [];
    for (let i = 0; i + state.len <= cells.length; i++) {
      const run = cells.slice(i, i + state.len);
      if (run.some((c, k) => k && c.ms - run[k - 1].ms !== HOUR)) continue;
      const who = people.filter((p) => run.every((c) => free.get(p.id)[at(c)]));
      if (who.length >= 2) best.push({ i, n: who.length, who });
    }
    best.sort((a, b) => b.n - a.n || a.i - b.i);
    const picked = [];
    for (const b of best) { if (picked.length >= 5) break; if (picked.every((p) => Math.abs(p.i - b.i) >= state.len)) picked.push(b); }
    const span = (i, len) => { const s = new Date(cells[i].ms), e = new Date(cells[i].ms + len * HOUR);
      return `${s.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, ${s.toLocaleTimeString(undefined, { hour: "numeric" })}–${e.toLocaleTimeString(undefined, { hour: "numeric" })}`; };

    const days = [...new Set(cells.map((c) => c.d))];
    const level = (n) => (n ? Math.min(4, Math.ceil((n / max) * 4)) : 0);

    // each day's best stretch: the most people free for all of it, then the longest (up to 8 hours)
    const dayBest = days.map((d) => {
      const ks = cells.map((c, k) => (c.d === d ? k : -1)).filter((k) => k >= 0);
      let top = null;
      for (let a = 0; a < ks.length; a++) {
        let who = people;
        for (let b = a; b < ks.length && b - a < 8; b++) {
          if (b > a && cells[ks[b]].ms - cells[ks[b - 1]].ms !== HOUR) break;
          who = who.filter((p) => free.get(p.id)[at(cells[ks[b]])]);
          if (who.length < 2) break;
          const len = b - a + 1;
          if (!top || who.length > top.who.length || (who.length === top.who.length && len > top.len)) top = { k: ks[a], len, who };
        }
      }
      const noteN = people.reduce((n, p) => n + p.notes.filter((x) => ks.some((k) => at(cells[k]) >= x.at && at(cells[k]) < x.until)).length, 0);
      return { d, ks, top, noteN };
    });
    const dayName = (d) => { const day = new Date(midnight); day.setDate(day.getDate() + d);
      return d === 0 ? "Today" : d === 1 ? "Tomorrow" : day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }); };
    const timeSpan = (k, len) => `${new Date(cells[k].ms).toLocaleTimeString(undefined, { hour: "numeric", minute: cells[k].ms % HOUR ? "2-digit" : undefined })} – ${new Date(cells[k].ms + len * HOUR).toLocaleTimeString(undefined, { hour: "numeric" })}`;
    const cards = `<div class="daycards">${dayBest.map(({ d, ks, top, noteN }) => `
      <button type="button" class="daycard${top ? "" : " none"}" ${top ? `data-cell="${top.k}" data-len="${top.len}"` : `data-cell="${ks[0]}" data-len="1"`}>
        <span class="dc-day">${esc(dayName(d))}</span>
        <span class="dc-best">${top ? `${esc(timeSpan(top.k, top.len))}` : "No overlap"}</span>
        <span class="dc-n">${top ? `<b>${top.who.length}</b> of ${people.length} free` : "Fewer than 2 people free at once"}${noteN ? ` · ${noteN} note${noteN > 1 ? "s" : ""}` : ""}</span>
        <span class="dc-bar" aria-hidden="true">${Array.from({ length: 24 }, (_, h) => { const k = cells.findIndex((c) => c.d === d && c.h === h); const on = top && k >= top.k && k < top.k + top.len; return `<i class="l${k < 0 ? 0 : level(counts[k])}${on ? " on" : ""}"></i>`; }).join("")}</span>
        <span class="dc-ticks" aria-hidden="true"><i>12a</i><i>6a</i><i>12p</i><i>6p</i><i></i></span>
      </button>`).join("")}</div>`;

    const whoSelect = `<label>Who <select id="tier"><optgroup label="Groups"><option value="">Everyone</option><option value="trustedFew">Levels 4 and 5</option><option value="council">Level 5</option><option value="level3">Level 3</option><option value="cognizants">Level 2</option></optgroup>${r.people.length ? `<optgroup label="One person">${[...r.people].sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="p:${esc(p.id)}">${esc(p.name)}</option>`).join("")}</optgroup>` : ""}</select></label>`;

    // ---------- one person: when they're free, day by day, on the viewer's clock ----------
    if (person) {
      const mine = bitsOf(person.free, r.hours);
      const isOn = (k) => Boolean(mine[at(cells[k])]);
      const dayRuns = days.map((d) => {
        const ks = cells.map((c, k) => (c.d === d ? k : -1)).filter((k) => k >= 0), out = [];
        for (let a = 0; a < ks.length; a++) {
          if (!isOn(ks[a])) continue;
          let b = a;
          while (b + 1 < ks.length && isOn(ks[b + 1]) && cells[ks[b + 1]].ms - cells[ks[b]].ms === HOUR) b++;
          out.push(b - a + 1 >= 24 ? "All day" : timeSpan(ks[a], b - a + 1));
          a = b;
        }
        return { d, out };
      });
      const total = cells.filter((_, k) => isOn(k)).length;
      const notes = person.notes.map((n) => `<li><b>${esc(dateLabel(n.date))}</b> (their date): ${esc(n.note)}</li>`).join("");
      view.innerHTML = `${subtabs("group")}
        <div class="row controls">
          <label>Days <select id="days"><option value="7">7</option><option value="14">14</option></select></label>
          ${whoSelect}
        </div>
        <div class="panel person">
          <h2>${esc(person.name)} <span class="note small">${esc(person.tierLabel ?? "")}</span></h2>
          <p class="note small">It's ${esc(timeIn(person.tz, Date.now(), { weekday: "short" }))} for them (${esc(zoneName(person.tz))}). Times below are on your clock (${esc(zoneName(myZone()))}).</p>
          ${total ? "" : `<p class="note">Not free at all in the next ${state.days} days.</p>`}
          <ul class="pdays">${dayRuns.map(({ d, out }) => `<li><b>${esc(dayName(d))}</b> <span class="${out.length ? "" : "note"}">${out.length ? out.map(esc).join(", ") : "Not free"}</span></li>`).join("")}</ul>
          <div class="hours heat mini">
            <div class="hrow head"><span></span>${Array.from({ length: 24 }, (_, h) => `<i>${h % 3 ? "" : hourLabel(h)}</i>`).join("")}</div>
            ${days.map((d) => { const day = new Date(midnight); day.setDate(day.getDate() + d);
              return `<div class="hrow"><span>${esc(day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }))}</span>${Array.from({ length: 24 }, (_, h) => { const k = cells.findIndex((c) => c.d === d && c.h === h); return k < 0 ? `<b class="gap"></b>` : `<b class="${isOn(k) ? "l4" : "l0"}"></b>`; }).join("")}</div>`; }).join("")}
          </div>
          ${notes ? `<h3>Their notes</h3><ul class="notes">${notes}</ul>` : ""}
          <div class="row" style="margin-top:14px"><a class="btn" href="#file/${esc(person.id)}">Open their file</a><button type="button" class="btn" id="everyone">Back to everyone</button></div>
        </div>`;
      view.querySelector("#days").value = state.days;
      view.querySelector("#tier").value = state.tier;
      view.querySelector("#days").onchange = (e) => groupView({ ...state, days: Number(e.target.value) });
      view.querySelector("#tier").onchange = (e) => groupView({ ...state, tier: e.target.value });
      view.querySelector("#everyone").onclick = () => groupView({ ...state, tier: "" });
      return;
    }

    view.innerHTML = `${subtabs("group")}
      <div class="row controls">
        <div class="seg" role="group" aria-label="Layout"><button type="button" class="btn${state.mode === "days" ? " main" : ""}" data-mode="days" aria-pressed="${state.mode === "days"}">Day cards</button><button type="button" class="btn${state.mode === "grid" ? " main" : ""}" data-mode="grid" aria-pressed="${state.mode === "grid"}">Grid</button></div>
        <label>Days <select id="days"><option value="7">7</option><option value="14">14</option></select></label>
        ${whoSelect}
        ${state.mode === "grid" ? `<label>Best times of <select id="len"><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option><option value="4">4 hours</option></select></label>` : ""}
      </div>
      <p class="note small">Your time: ${esc(zoneName(myZone()))}. ${state.mode === "days" ? "Each day shows its best stretch, when the most people are free the whole time. Tap a day for who's in, and a name for their week." : "Darker means more people free. Tap an hour for who's in, and a name for their week."}</p>
      ${people.length ? "" : `<p class="note">No one has filled in their availability yet. <a href="#schedule/mine">Fill in yours</a>.</p>`}
      ${state.mode === "days" ? `${cards}<div id="cell" class="panel cellinfo" hidden></div>` : `
      ${picked.length ? `<h3>Best times</h3><ol class="best">${picked.map((b) => `<li><button type="button" data-cell="${b.i}">${esc(span(b.i, state.len))}</button> <span class="note small">${b.n} of ${people.length} free</span></li>`).join("")}</ol>` : ""}
      <h3>Who's free <span class="note small">(${people.length} ${people.length === 1 ? "person" : "people"})</span></h3>
      <div class="hours heat">
        <div class="hrow head"><span></span>${Array.from({ length: 24 }, (_, h) => `<i>${h % 3 ? "" : hourLabel(h)}</i>`).join("")}</div>
        ${days.map((d) => {
          const day = new Date(midnight); day.setDate(day.getDate() + d);
          const row = Array.from({ length: 24 }, (_, h) => { const k = cells.findIndex((c) => c.d === d && c.h === h); return k < 0 ? `<b class="gap"></b>` : `<b class="l${level(counts[k])}" data-cell="${k}" title="${counts[k]} free"></b>`; });
          return `<div class="hrow"><span>${esc(day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }))}</span>${row.join("")}</div>`;
        }).join("")}
      </div>
      <div id="cell" class="panel cellinfo" hidden></div>`}
      <details class="more"><summary>Everyone's time right now</summary>
      <ul class="clocks">${people.map((p) => `<li><a href="#file/${esc(p.id)}">${esc(p.name)}</a> <span class="note small">${esc(timeIn(p.tz, Date.now(), { weekday: "short" }))} · ${esc(zoneName(p.tz))}</span></li>`).join("") || `<li class="note">No one yet.</li>`}</ul></details>
      ${r.missing?.length ? `<p class="note small">Not filled in yet (only the Council sees this): ${r.missing.map(esc).join(", ")}</p>` : ""}`;

    view.querySelector("#days").value = state.days;
    view.querySelector("#tier").value = state.tier;
    for (const b of view.querySelectorAll("[data-mode]")) b.onclick = () => { try { localStorage.setItem(MODE, b.dataset.mode); } catch { /* blocked */ } groupView({ ...state, mode: b.dataset.mode }); };
    if (view.querySelector("#len")) view.querySelector("#len").value = state.len;
    view.querySelector("#days").onchange = (e) => groupView({ ...state, days: Number(e.target.value) });
    view.querySelector("#tier").onchange = (e) => groupView({ ...state, tier: e.target.value });
    if (view.querySelector("#len")) view.querySelector("#len").onchange = (e) => groupView({ ...state, len: Number(e.target.value) });

    const info = view.querySelector("#cell");
    const show = (k, len = 1) => {
      const c = cells[k], i = at(c);
      const yes = len > 1 ? (picked.find((b) => b.i === k)?.who ?? dayBest.find((x) => x.top?.k === k)?.top.who ?? freeAt(i)) : freeAt(i);
      const no = people.filter((p) => !yes.includes(p));
      const notes = people.flatMap((p) => p.notes.filter((n) => n.at < i + len && n.until > i).map((n) => `<li><b>${esc(p.name)}</b>: ${esc(n.note)}</li>`));
      info.hidden = false;
      info.innerHTML = `<h2>${esc(span(k, len))}</h2>
        <p><b>${yes.length}</b> of ${people.length} free${len > 1 ? " the whole time" : ""}</p>
        ${yes.length ? `<p class="who yes">${yes.map((p) => `<button type="button" data-p="${esc(p.id)}" title="See ${esc(p.name)}'s schedule">${esc(p.name)} <i>${esc(timeIn(p.tz, c.ms))}</i></button>`).join("")}</p>` : ""}
        ${no.length ? `<p class="who no">${no.map((p) => `<button type="button" data-p="${esc(p.id)}" title="See ${esc(p.name)}'s schedule">${esc(p.name)} <i>${esc(timeIn(p.tz, c.ms))}</i></button>`).join("")}</p>` : ""}
        ${notes.length ? `<h3>Notes</h3><ul class="notes">${notes.join("")}</ul>` : ""}`;
      for (const x of view.querySelectorAll(".heat b.sel, .daycard.sel")) x.classList.remove("sel");
      view.querySelector(`.daycard[data-cell="${k}"]`)?.classList.add("sel");
      for (let j = k; j < k + len; j++) view.querySelector(`.heat b[data-cell="${j}"]`)?.classList.add("sel");
      for (const b of info.querySelectorAll("[data-p]")) b.onclick = () => groupView({ ...state, tier: "p:" + b.dataset.p });
      info.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    for (const b of view.querySelectorAll(".daycard")) b.onclick = () => show(Number(b.dataset.cell), Number(b.dataset.len));
    if (view.querySelector(".heat")) view.querySelector(".heat").onclick = (e) => { const b = e.target.closest("b[data-cell]"); if (b) show(Number(b.dataset.cell)); };
    for (const b of view.querySelectorAll(".best button")) b.onclick = () => show(Number(b.dataset.cell), state.len);
  }

  // ---------- your own ----------
  async function mineView() {
    loading("Opening your availability");
    let r;
    try { r = await ask("avail"); } catch (e) { return failed(e); }
    const browser = myZone();
    if (!r.tz) {
      view.innerHTML = `${subtabs("mine")}<div class="panel" id="tzp"><h2>Your time zone</h2>
        <p>Your hours are kept in your own time zone, so they stay right when the clocks change and everyone else sees them on their own clock.</p>
        <label class="f"><span>Time zone</span><select id="tz">${zoneOptions(suggested())}</select></label>
        <div class="row"><button class="btn main" type="button" id="go">Use this time zone</button></div></div>`;
      view.querySelector("#go").onclick = async (e) => {
        e.target.disabled = true;
        try { await ask("avail.save", { tz: view.querySelector("#tz").value }); mineView(); } catch (err) { say(view.querySelector("#tzp"), err.message, false); e.target.disabled = false; }
      };
      return;
    }

    // Each day is a list of time ranges ("7 PM – 11 PM"), picked from dropdowns. A range past midnight carries
    // into the next day. Stored as before: 24 hours a day (lib/personnel/schedule.js), so nothing else changes.
    const FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const week = DAYNAMES.map((n, d) => Array.from({ length: 24 }, (_, h) => getBit(r.week, d * 24 + h)));
    const dates = Array.from({ length: r.days_ahead }, (_, i) => addDays(r.today, i));
    const dayState = new Map(dates.map((date) => {
      const o = r.days[date];
      return [date, { hours: o?.hours ? bitsOf(o.hours, 24) : null, note: o?.note ?? "", dirty: false }];
    }));
    const usual = (date) => week[weekdayOf(date)];
    let weekDirty = false, showDates = dates.some((d) => dayState.get(d).hours || dayState.get(d).note);

    const hourText = (h) => new Date(2000, 0, 1, h % 24).toLocaleTimeString(undefined, { hour: "numeric" });
    const runs = (bits) => { const out = []; for (let h = 0; h < 24; h++) if (bits[h] && !bits[h - 1]) { let e = h; while (bits[e]) e++; out.push([h, e]); } return out; };
    const hourOpts = (from, to, sel) => Array.from({ length: to - from + 1 }, (_, k) => from + k).map((h) => '<option value="' + h + '"' + (h === sel ? " selected" : "") + ">" + esc(h === 24 ? "12 AM (midnight)" : hourText(h)) + "</option>").join("");
    const PRESETS = [["Evenings", 18, 23], ["Afternoons", 12, 18], ["All day", 0, 24]];

    // one day's editor; get() is its 24 hours, set(bits, spill) changes them (spill: hours past midnight, for the next day)
    const dayRow = (key, title, bits, { sub = "", extra = "" } = {}) => {
      const rs = runs(bits);
      return '<div class="aday" data-k="' + key + '">' +
        '<div class="ahead"><b>' + esc(title) + "</b>" + (sub ? ' <span class="note small">' + sub + "</span>" : "") + "</div>" +
        '<div class="aranges">' + (rs.length ? rs.map(([f, t], i) => '<span class="arange">' + (f === 0 && t < 24 ? "until " + esc(hourText(t)) : esc(hourText(f)) + " – " + esc(t === 24 ? "midnight" : hourText(t))) + ' <button type="button" class="ax" data-rm="' + i + '" aria-label="Remove ' + esc(hourText(f)) + ' to ' + esc(hourText(t)) + '">✕</button></span>').join("") : '<span class="note">Not free</span>') + "</div>" +
        '<div class="aquick">' + PRESETS.map(([l, f, t]) => '<button type="button" class="btn sm" data-pre="' + f + "-" + t + '">' + l + "</button>").join("") +
        '<button type="button" class="btn sm" data-none>Not free</button><button type="button" class="btn sm main" data-add>+ Add time</button>' + extra + "</div>" +
        '<div class="aadd" hidden><label>From <select data-f>' + hourOpts(0, 23, 19) + "</select></label>" +
        '<label>to <select data-t>' + hourOpts(1, 24, 23) + '<option value="25">1 AM (next day)</option><option value="26">2 AM (next day)</option><option value="27">3 AM (next day)</option><option value="28">4 AM (next day)</option></select></label>' +
        '<button type="button" class="btn main sm" data-ok>Add</button><button type="button" class="btn sm" data-cancel>Cancel</button></div></div>';
    };

    const save = (() => {
      let timer = 0, busy = false, again = false;
      const status = (t, cls = "") => { const el = view.querySelector("#astatus"); if (el) { el.textContent = t; el.className = "astatus " + cls; } };
      async function run() {
        if (busy) { again = true; return; }
        busy = true; status("Saving…");
        try {
          // marked saved before it's sent, so a change made meanwhile counts as new; marked unsaved again if it fails
          if (weekDirty) { weekDirty = false; try { await ask("avail.save", { tz: r.tz, week: toHex(week.flat()) }); } catch (err) { weekDirty = true; throw err; } }
          const today = new Intl.DateTimeFormat("en-CA", { timeZone: r.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());
          const changed = dates.filter((d) => dayState.get(d).dirty && d >= today); // a day that's over can't be changed any more
          for (let i = 0; i < changed.length; i += 4) {
            const days = {}, some = changed.slice(i, i + 4);
            for (const d of some) { const st = dayState.get(d); st.dirty = false; days[d] = st.hours || st.note.trim() ? { hours: st.hours ? toHex(st.hours) : null, note: st.note } : null; }
            try { await ask("avail.save", { days }); } catch (err) { for (const d of some) dayState.get(d).dirty = true; throw err; }
          }
          unsaved = again;
          status("Saved ✓ " + new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) + " · everyone sees it now", "ok");
        } catch (err) {
          // no answer or no connection: tried again by itself. Anything Core Systems turned down needs a change first.
          const retry = !(err.status >= 400 && err.status < 500) || [408, 429].includes(err.status);
          status("Not saved yet: " + err.message + (retry ? " Trying again in 15 seconds; keep this page open." : ""), "bad");
          if (retry) { clearTimeout(timer); timer = setTimeout(run, 15000); }
        }
        busy = false;
        if (again) { again = false; run(); }
      }
      return (soon = 700) => { unsaved = true; status("Saving…"); clearTimeout(timer); timer = setTimeout(run, soon); };
    })();

    function draw() {
      const open = [...view.querySelectorAll(".aadd:not([hidden])")].map((x) => x.closest(".aday").dataset.k);
      view.innerHTML = subtabs("mine") + '<div class="panel avail">' +
        '<div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Your availability</h2><span class="astatus" id="astatus"></span></div>' +
        '<p class="note small">Times are in <b>' + esc(zoneName(r.tz)) + "</b> (it's " + esc(timeIn(r.tz)) + " there now)" + (zoneName(r.tz) !== zoneName(browser) ? "; this device is on " + esc(zoneName(browser)) : "") + '. <button type="button" class="link" id="tzopen">Change time zone</button></p>' +
        '<div class="row" id="tzrow" hidden><select id="tz">' + zoneOptions(r.tz) + '</select><button type="button" class="btn main sm" id="tzsave">Use it</button></div>' +
        "<h3>1. Your normal week</h3><p class=\"note small\">When you're usually free. Changes save on their own.</p>" +
        FULL.map((n, d) => dayRow("w" + d, n, week[d], { extra: '<select class="acopy" aria-label="Copy ' + n + ' to"><option value="">Copy to…</option><option value="wd">Weekdays</option><option value="we">Weekend</option><option value="all">Every day</option></select>' })).join("") +
        "<h3>2. Different on a date?</h3><p class=\"note small\">For the next two weeks. Anything you don't change follows your normal week. A note shows to everyone (up to " + r.noteMax + " characters).</p>" +
        (showDates ? dates.map((date) => { const st = dayState.get(date);
          return dayRow(date, dateLabel(date), st.hours ?? usual(date), { sub: st.hours ? '<span class="tag">Changed</span>' : "Normal week",
            extra: (st.hours ? '<button type="button" class="btn sm" data-back>Back to normal</button>' : "") + '<input class="anote" type="text" maxlength="' + r.noteMax + '" placeholder="Note, e.g. might be late" value="' + esc(st.note) + '" aria-label="Note for ' + esc(dateLabel(date)) + '">' }); }).join("")
          : '<button type="button" class="btn" id="showdates">Change a date or add a note</button>') +
        "</div>";
      for (const k of open) view.querySelector('.aday[data-k="' + k + '"] .aadd')?.removeAttribute("hidden");
      wire();
    }

    // the hours behind a row, and changing them
    const get = (k) => (k[0] === "w" ? week[+k.slice(1)] : (dayState.get(k).hours ?? usual(k)));
    function set(k, bits, spill = []) {
      if (k[0] === "w") {
        const d = +k.slice(1); week[d] = bits; weekDirty = true;
        if (spill.length) { const n = (d + 1) % 7; week[n] = week[n].map((b, h) => b || spill[h] || 0); }
      } else {
        const st = dayState.get(k); st.hours = bits; st.dirty = true;
        const next = addDays(k, 1);
        if (spill.length && dayState.has(next)) { const ns = dayState.get(next); ns.hours = (ns.hours ?? usual(next)).map((b, h) => b || spill[h] || 0); ns.dirty = true; }
      }
      draw(); save();
    }
    function wire() {
      view.querySelector("#tzopen").onclick = () => { view.querySelector("#tzrow").hidden = false; };
      view.querySelector("#tzsave").onclick = async () => {
        try { await ask("avail.save", { tz: view.querySelector("#tz").value }); mineView(); } catch (e) { say(view.querySelector(".panel"), e.message, false); }
      };
      view.querySelector("#showdates")?.addEventListener("click", () => { showDates = true; draw(); });
      for (const row of view.querySelectorAll(".aday")) {
        const k = row.dataset.k, add = row.querySelector(".aadd");
        row.querySelector("[data-add]").onclick = () => { add.hidden = false; row.querySelector("[data-f]").focus(); };
        row.querySelector("[data-cancel]").onclick = () => { add.hidden = true; };
        row.querySelector("[data-none]").onclick = () => set(k, Array(24).fill(0));
        for (const p of row.querySelectorAll("[data-pre]")) p.onclick = () => { const [f, t] = p.dataset.pre.split("-").map(Number); set(k, get(k).map((b, h) => (h >= f && h < t ? 1 : b))); };
        for (const x of row.querySelectorAll("[data-rm]")) x.onclick = () => { const [f, t] = runs(get(k))[+x.dataset.rm]; set(k, get(k).map((b, h) => (h >= f && h < t ? 0 : b))); };
        const fSel = row.querySelector("[data-f]"), tSel = row.querySelector("[data-t]");
        fSel.onchange = () => { if (+tSel.value <= +fSel.value) tSel.value = String(Math.min(24, +fSel.value + 3)); };
        row.querySelector("[data-ok]").onclick = () => {
          const f = +fSel.value, t = +tSel.value;
          if (t <= f) { tSel.focus(); return; }
          const bits = get(k).map((b, h) => (h >= f && h < Math.min(t, 24) ? 1 : b));
          const spill = t > 24 ? Array.from({ length: 24 }, (_, h) => (h < t - 24 ? 1 : 0)) : [];
          add.hidden = true; set(k, bits, spill);
        };
        row.querySelector(".acopy")?.addEventListener("change", (e) => {
          const d = +k.slice(1), to = { wd: [0, 1, 2, 3, 4], we: [5, 6], all: [0, 1, 2, 3, 4, 5, 6] }[e.target.value] ?? [];
          // a night that runs past midnight takes its early hours on the next day with it
          const nxt = week[(d + 1) % 7], early = week[d][23] ? nxt.map((b, h) => (h < nxt.indexOf(0) || nxt.indexOf(0) < 0 ? b : 0)) : null;
          const src = week[d].slice();
          for (const x of to) week[x] = src.slice();
          if (early) for (const x of to) week[(x + 1) % 7] = week[(x + 1) % 7].map((b, h) => b || early[h]);
          weekDirty = true; draw(); save();
        });
        row.querySelector("[data-back]")?.addEventListener("click", () => { const st = dayState.get(k); st.hours = null; st.dirty = true; draw(); save(); });
        const note = row.querySelector(".anote");
        if (note) { note.oninput = () => { const st = dayState.get(k); st.note = note.value; st.dirty = true; save(1200); }; }
      }
    }
    draw();
    const st0 = view.querySelector("#astatus"); if (st0) st0.textContent = r.updatedAt ? "Saved · everyone sees it" : "Nothing saved yet";
  }

  // A member's file: their time now, and when they're free this week (on the viewer's clock).
  async function strip(id) {
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const from = midnight.getTime();
    const r = await ask("avail.group", { from, hours: 24 * 7, ids: [id] });
    const p = r.people[0];
    if (!p) return "";
    const bits = bitsOf(p.free, r.hours);
    const rows = Array.from({ length: 7 }, (_, d) => {
      const day = new Date(from + d * 24 * HOUR);
      return `<div class="hrow"><span>${esc(day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }))}</span>${Array.from({ length: 24 }, (_, h) => `<b class="${bits[d * 24 + h] ? "l4" : "l0"}"></b>`).join("")}</div>`;
    });
    const notes = p.notes.map((n) => `<li>${esc(dateLabel(n.date))}: ${esc(n.note)}</li>`).join("");
    return `<h3>Schedule</h3><p class="note small">It's ${esc(timeIn(p.tz, Date.now(), { weekday: "short" }))} for them (${esc(zoneName(p.tz))}). This week, on your clock:</p>
      <div class="hours heat mini"><div class="hrow head"><span></span>${Array.from({ length: 24 }, (_, h) => `<i>${h % 6 ? "" : hourLabel(h)}</i>`).join("")}</div>${rows.join("")}</div>
      ${notes ? `<ul class="notes">${notes}</ul>` : ""}`;
  }

  return { groupView: () => groupView(), mineView, strip };
}
