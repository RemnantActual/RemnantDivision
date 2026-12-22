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

export function scheduleViews({ ask, esc, say, view, loading, failed, session }) {
  const subtabs = (on) => document.body.classList.contains("viewing-as") ? "" : `<div class="row subtabs"><a class="btn${on === "group" ? " main" : ""}" href="#schedule">Group</a><a class="btn${on === "mine" ? " main" : ""}" href="#schedule/mine">My availability</a></div>`;

  // ---------- the group ----------
  // Day cards first (each day's best stretch, in plain words), or the full grid; the choice is kept
  const MODE = "pw-sched-mode";
  const savedMode = () => { try { return localStorage.getItem(MODE) === "grid" ? "grid" : "days"; } catch { return "days"; } };
  async function groupView(state = { days: 7, len: 2, tier: "", mode: savedMode() }) {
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
    try { r = await ask("avail.group", { from, hours }); } catch (e) { return failed(e); }
    const people = r.people.filter((p) => !state.tier || p.tier === state.tier || (state.tier === "trustedFew" && p.tier === "council"));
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

    view.innerHTML = `${subtabs("group")}
      <div class="row controls">
        <div class="seg" role="group" aria-label="Layout"><button type="button" class="btn${state.mode === "days" ? " main" : ""}" data-mode="days" aria-pressed="${state.mode === "days"}">Day cards</button><button type="button" class="btn${state.mode === "grid" ? " main" : ""}" data-mode="grid" aria-pressed="${state.mode === "grid"}">Grid</button></div>
        <label>Days <select id="days"><option value="7">7</option><option value="14">14</option></select></label>
        <label>Who <select id="tier"><option value="">Everyone</option><option value="trustedFew">Trusted Few and Council</option><option value="council">Council</option><option value="cognizants">Cognizants</option></select></label>
        ${state.mode === "grid" ? `<label>Best times of <select id="len"><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option><option value="4">4 hours</option></select></label>` : ""}
      </div>
      <p class="note small">Your time: ${esc(zoneName(myZone()))}. ${state.mode === "days" ? "Each day shows its best stretch, when the most people are free the whole time. Tap a day for who's in." : "Darker means more people free. Tap an hour for who's in."}</p>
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
        ${yes.length ? `<p class="who yes">${yes.map((p) => `<span>${esc(p.name)} <i>${esc(timeIn(p.tz, c.ms))}</i></span>`).join("")}</p>` : ""}
        ${no.length ? `<p class="who no">${no.map((p) => `<span>${esc(p.name)} <i>${esc(timeIn(p.tz, c.ms))}</i></span>`).join("")}</p>` : ""}
        ${notes.length ? `<h3>Notes</h3><ul class="notes">${notes.join("")}</ul>` : ""}`;
      for (const x of view.querySelectorAll(".heat b.sel, .daycard.sel")) x.classList.remove("sel");
      view.querySelector(`.daycard[data-cell="${k}"]`)?.classList.add("sel");
      for (let j = k; j < k + len; j++) view.querySelector(`.heat b[data-cell="${j}"]`)?.classList.add("sel");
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

    const week = DAYNAMES.map((n, d) => ({ key: `w${d}`, label: n, bits: Array.from({ length: 24 }, (_, h) => getBit(r.week, d * 24 + h)) }));
    const usual = (date) => week[weekdayOf(date)].bits.slice();
    const dates = Array.from({ length: r.days_ahead }, (_, i) => addDays(r.today, i));
    const dayState = new Map(dates.map((date) => {
      const o = r.days[date];
      return [date, { hours: o?.hours ? bitsOf(o.hours, 24) : null, note: o?.note ?? "", dirty: false }];
    }));
    let weekDirty = false;

    view.innerHTML = `${subtabs("mine")}
      <div class="panel">
        <div class="row" style="justify-content:space-between"><h2 style="margin:0">Your availability</h2>
          <label class="small">Time zone <select id="tz">${zoneOptions(r.tz)}</select></label></div>
        <p class="note small">All the hours below are in <b>${esc(zoneName(r.tz))}</b>${zoneName(r.tz) !== zoneName(browser) ? ` (this device is on ${esc(zoneName(browser))})` : ""}. Click or drag across hours to mark when you're free; again to unmark. It's ${esc(timeIn(r.tz))} there now.</p>
        <h3>Usual week</h3>
        <p class="note small">Your normal pattern. Each date below starts from it; change the dates that are different.</p>
        <div id="week"></div>
        <div class="row" style="margin-top:10px"><button class="btn" type="button" id="wclear">Clear the week</button></div>
        <h3>The next two weeks</h3>
        <p class="note small">Dimmed rows follow your usual week; paint a row to change just that date. A note shows to everyone on the schedule (up to ${r.noteMax} characters).</p>
        <div id="dates"></div>
        <div class="row" style="margin-top:18px"><button class="btn main" type="button" id="save">Save</button><span class="note small" id="dirty"></span></div>
      </div>`;
    const panel = view.querySelector(".panel");
    const dirtyNote = () => { const n = [...dayState.values()].filter((s) => s.dirty).length + (weekDirty ? 1 : 0); view.querySelector("#dirty").textContent = n ? "Unsaved changes" : ""; };

    const drawDates = () => {
      const box = view.querySelector("#dates");
      const rows = dates.map((date) => {
        const st = dayState.get(date);
        return { key: date, label: esc(dateLabel(date)), cls: st.hours ? "changed" : "usual", bits: st.hours ? st.hours.slice() : usual(date) };
      });
      paintGrid(box, rows, (k, b) => { const st = dayState.get(k); st.hours = b.slice(); st.dirty = true; drawDates(); dirtyNote(); }, {
        after: (row) => { const st = dayState.get(row.key);
          return `<div class="row dtools" data-date="${row.key}"><input type="text" maxlength="${r.noteMax}" placeholder="Note (optional)" value="${esc(st.note)}" aria-label="Note for ${esc(dateLabel(row.key))}">
            <button class="btn" type="button" data-a="busy">Busy all day</button>
            <button class="btn" type="button" data-a="usual"${st.hours ? "" : " disabled"}>Back to usual</button></div>`; }
      });
      for (const t of box.querySelectorAll(".dtools")) {
        const st = dayState.get(t.dataset.date);
        t.querySelector("input").oninput = (e) => { st.note = e.target.value; st.dirty = true; dirtyNote(); };
        t.querySelector('[data-a="busy"]').onclick = () => { st.hours = Array(24).fill(0); st.dirty = true; drawDates(); dirtyNote(); };
        t.querySelector('[data-a="usual"]').onclick = () => { st.hours = null; st.dirty = true; drawDates(); dirtyNote(); };
      }
    };
    paintGrid(view.querySelector("#week"), week, () => { weekDirty = true; drawDates(); dirtyNote(); });
    view.querySelector("#wclear").onclick = () => { for (const w of week) w.bits.fill(0); weekDirty = true; paintGrid(view.querySelector("#week"), week, () => { weekDirty = true; drawDates(); dirtyNote(); }); drawDates(); dirtyNote(); };
    drawDates();

    const tzSel = view.querySelector("#tz");
    tzSel.onchange = () => { weekDirty = true; dirtyNote(); };
    view.querySelector("#save").onclick = async (e) => {
      const btn = e.target;
      btn.disabled = true;
      try {
        // the week and zone first, then the dates a few at a time (each message to Core Systems is small)
        await ask("avail.save", { tz: tzSel.value, week: toHex(week.flatMap((w) => w.bits)) });
        const changed = dates.filter((d) => dayState.get(d).dirty);
        for (let i = 0; i < changed.length; i += 4) {
          const days = {};
          for (const d of changed.slice(i, i + 4)) {
            const s = dayState.get(d);
            days[d] = s.hours || s.note.trim() ? { hours: s.hours ? toHex(s.hours) : null, note: s.note } : null;
          }
          await ask("avail.save", { days });
        }
        weekDirty = false;
        for (const s of dayState.values()) s.dirty = false;
        dirtyNote();
        say(panel, "Saved.", true);
        if (tzSel.value !== r.tz) mineView();
      } catch (err) { say(panel, err.message, false); }
      btn.disabled = false;
    };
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
