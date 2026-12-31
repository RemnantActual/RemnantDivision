// The Council's tools on the Personnel page.
//   #council          who sees each field of every file, site-wide
//   #edit/<id>        change any answer on a member's file, their agreements, and who may see that file
//   the View as bar   see the site as a tier or as one member would (read only), from any page
// Core Systems checks every one of these is from the Council (lib/personnel/ops.js).

const AS = "pw-as";
export const viewingAs = () => { try { return JSON.parse(sessionStorage.getItem(AS) || "null"); } catch { return null; } };
const setViewingAs = (v) => (v ? sessionStorage.setItem(AS, JSON.stringify(v)) : sessionStorage.removeItem(AS));

const TIER_CHOICES = [["cognizants", "Level 2 and up"], ["level3", "Level 3 and up"], ["trustedFew", "Level 4 and up"], ["council", "Level 5 only"]];
const tierName = (t) => TIER_CHOICES.find(([k]) => k === t)?.[1] ?? "Council only";

export function councilViews(h) {
  const { ask, esc, say, view, loading, failed, form, fieldsOf, control, valuesOf, liveCounts, sendPatch, isAgreement, cleanLabel, render, groupPanel, groupSwitches, people, changed } = h;

  const go = (hash) => (location.hash === hash ? render() : (location.hash = hash)); // the hashchange draws it

  // ---------- View as ----------
  // Drawn under the tabs for the Council. The choice lasts until changed or the tab is closed.
  async function drawBar(bar, people) {
    const v = viewingAs();
    bar.hidden = false;
    bar.innerHTML = `<label>View as <select id="as">
        <option value="">Myself (Level 5)</option>
        <optgroup label="A clearance level">${[["trustedFew", "Level 4"], ["level3", "Level 3"], ["cognizants", "Level 2"], ["level1", "Level 1"], ["randoms", "Level 0"]].map(([t, l]) => `<option value="tier:${t}">${l}</option>`).join("")}</optgroup>
        <optgroup label="A member">${(people ?? []).filter((p) => !p.guest).map((p) => `<option value="id:${esc(p.id)}">${esc(p.name)}</option>`).join("")}</optgroup>
      </select></label>
      ${v ? `<span class="as-on">Viewing as <b>${esc(v.me.viewingAs.name)}</b> · read only</span><button class="btn" type="button" id="asoff">Back to myself</button>` : ""}`;
    const sel = bar.querySelector("#as");
    sel.value = v ? (v.as.tier ? `tier:${v.as.tier}` : `id:${v.as.id}`) : "";
    if (v?.as.id && !sel.value) sel.insertAdjacentHTML("beforeend", `<option value="id:${esc(v.as.id)}" selected>${esc(v.me.viewingAs.name)}</option>`);
    sel.onchange = async () => {
      const [kind, val] = sel.value.split(":");
      if (!kind) { setViewingAs(null); return go(location.hash || "#roster"); }
      const as = kind === "tier" ? { tier: val } : { id: val };
      sel.disabled = true;
      try {
        const r = await ask("me", { as });
        setViewingAs({ as, me: r.me });
        // on Documents, stay there: that's what is being checked
        const doc = /^#documents(\/\d+)?/.exec(location.hash);
        go(doc ? doc[0] : r.me.canRoster ? "#roster" : as.tier ? "#roster" : "#me");
      } catch (e) { sel.disabled = false; alert(e.message); }
    };
    bar.querySelector("#asoff")?.addEventListener("click", () => { setViewingAs(null); go(location.hash || "#roster"); });
  }

  // ---------- who can go into the facility without being Council ----------
  // Someone without a tier has no file to open, so they are added here by their Discord ID.
  async function testers(view) {
    let list;
    try { list = (await ask("council.testers")).testers; } catch { return; } // a Core Systems from before this doesn't know the question
    if (!view.querySelector("form")) return; // they've gone to another tab
    const el = document.createElement("form");
    el.className = "panel"; el.noValidate = true; el.style.marginBottom = "16px"; view.prepend(el);
    const draw = () => {
      el.innerHTML = '<h2>Facility testers</h2><p class="note small">A TESTER can go into the facility without being Council. It opens nothing else. You can also switch it on someone\'s file.</p>' +
        (list.length ? '<div class="vis">' + list.map((t) => "<div class=\"row\" style=\"justify-content:space-between\"><span>" + esc(t.name) + (t.tierLabel ? ' <span class="note small">' + esc(t.tierLabel) + "</span>" : "") + '</span><button type="button" class="btn sm" data-off="' + esc(t.id) + '" aria-label="Remove ' + esc(t.name) + '">Remove</button></div>').join("") + "</div>" : '<p class="note">No testers yet.</p>') +
        '<div class="row" style="margin-top:12px"><input type="text" name="who" inputmode="numeric" maxlength="25" placeholder="Discord ID" aria-label="Discord ID of someone in the server" style="flex:1;min-width:0"><button class="btn" type="submit">Add tester</button></div>';
    };
    const save = async (btn, id, on) => {
      btn.disabled = true;
      try { const r = await ask("council.tester.save", { id, on }); list = list.filter((t) => t.id !== id); if (on) list.push(r.person); list.sort((x, y) => x.name.localeCompare(y.name)); draw(); say(el, on ? r.person.name + " can go in now." : r.person.name + " is not a tester any more.", true); }
      catch (err) { btn.disabled = false; say(el, err.message, false); }
    };
    draw();
    el.onclick = (e) => { const b = e.target.closest("[data-off]"); if (b) save(b, b.dataset.off, false); };
    el.onsubmit = (e) => { e.preventDefault(); const id = el.elements.who.value.trim(); if (!/^\d{15,25}$/.test(id)) return say(el, "That isn't a Discord ID. In Discord, right-click them and Copy User ID.", false); save(el.querySelector("[type=submit]"), id, true); };
  }

  // ---------- what testers wrote from inside the game ----------
  async function notesPanel(view) {
    let r, done = false;
    try { r = await ask("council.notes", { done }); } catch { return; } // a Core Systems from before this doesn't know the question
    if (!view.querySelector("form")) return;
    const el = document.createElement("section");
    el.className = "panel"; el.style.marginBottom = "16px"; view.prepend(el);
    const btn = (act, id, text) => '<button type="button" class="btn sm" data-' + act + '="' + esc(id) + '">' + text + "</button>";
    const draw = () => {
      const more = (done ? r.handled : r.open) - r.notes.length;
      el.innerHTML = "<h2>Tester notes" + (r.open ? " (" + r.open + ")" : "") + '</h2><p class="note small">Left from the pause menu inside the facility.</p>' +
        (r.notes.length ? r.notes.map((n) => '<div style="border-top:1px solid;border-color:color-mix(in srgb,currentColor 18%,transparent);padding:12px 0"><p style="margin:0 0 6px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(n.text) + '</p><p class="note small" style="margin:0 0 8px;overflow-wrap:anywhere">' + esc(n.name) + " · " + esc(new Date(n.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })) + (n.where ? "<br>" + esc(n.where) : "") + (n.build ? " · build " + esc(n.build) : "") + '</p><div class="row" style="gap:8px">' + btn("done", n.id, n.done ? "Open again" : "Handled") + (n.done ? btn("rm", n.id, "Delete") : "") + "</div></div>").join("") : '<p class="note">' + (done ? "None handled yet." : "No notes waiting.") + "</p>") +
        (more > 0 ? '<p class="note small">' + more + " older " + (more === 1 ? "note" : "notes") + " not shown.</p>" : "") +
        '<div class="row" style="margin-top:12px;gap:8px"><button type="button" class="btn sm" data-tab>' + (done ? "Show open notes" : "Show handled notes (" + r.handled + ")") + "</button></div>";
    };
    const load = async () => { r = await ask("council.notes", { done }); draw(); };
    draw();
    el.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if ("rm" in b.dataset && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Delete for good?"; return; }
      b.disabled = true;
      try {
        if ("tab" in b.dataset) done = !done;
        else if ("rm" in b.dataset) await ask("council.note.remove", { id: b.dataset.rm });
        else await ask("council.note.save", { id: b.dataset.done, done: !done });
        await load();
      } catch (err) { if ("tab" in b.dataset) done = !done; b.disabled = false; say(el, err.message, false); }
    };
  }

  // ---------- site-wide field visibility ----------
  async function fieldsView() {
    loading("Opening the Council's settings");
    let f, r;
    try { [f, r] = await Promise.all([form(), ask("council.fields")]); } catch (e) { return failed(e); }
    const changed = new Set(r.changed);
    const steps = f.steps.filter((s) => s.fields.some((fd) => fd.id in r.tiers));
    view.innerHTML = `<form class="panel" novalidate><h2>Who sees each field</h2>
      <p class="note small">For everyone's file. A member always sees all of their own file, and the Council sees everything. Below that, a field shows to the clearance level set here and the levels above it. One member's file can have its own rules (open their file, then Edit file).</p>
      ${steps.map((s) => `<h3>${esc(s.label)}</h3><div class="vis">${s.fields.filter((fd) => fd.id in r.tiers).map((fd) => `
        <label><span>${esc(cleanLabel(fd.label))}${changed.has(fd.id) ? ` <em>changed</em>` : ""}</span>
          <select name="${esc(fd.id)}">${TIER_CHOICES.map(([t, l]) => `<option value="${t}"${r.tiers[fd.id] === t ? " selected" : ""}>${l}</option>`).join("")}</select></label>`).join("")}</div>`).join("")}
      <div class="row" style="margin-top:18px"><button class="btn main" type="submit">Save</button></div></form>`;
    const el = view.querySelector("form");
    testers(view).then(() => notesPanel(view));
    el.onsubmit = async (e) => {
      e.preventDefault();
      const tiers = {};
      for (const s of el.querySelectorAll("select")) if (s.value !== r.tiers[s.name]) tiers[s.name] = s.value;
      if (!Object.keys(tiers).length) return say(el, "Nothing changed.", true);
      const btn = el.querySelector("[type=submit]"); btn.disabled = true;
      try { const x = await ask("council.fields.save", { tiers }); Object.assign(r.tiers, tiers); say(el, x.text, true); } catch (err) { say(el, err.message, false); }
      btn.disabled = false;
    };
  }

  // ---------- one member's file ----------
  // One screen for a file: every answer with who can see it beside it, the agreements, the Council's own fields,
  // and the seal / hide switches. One Save sends only what changed.
  const XTYPES = [["text", "Text"], ["multiline", "Multi-line"], ["date", "Date"], ["number", "Number"], ["link", "Link"]];
  async function editView(id) {
    loading("Opening the file for editing");
    let f, r;
    try { [f, r] = await Promise.all([form(), ask("council.file", { id })]); } catch (e) { return failed(e); }
    const p = Object.assign(r.person, { joins: r.joins });
    const edited = new Set(r.councilEdited);
    // only questions they answered: an empty one has nothing to change or hide, so it isn't shown
    const has = (fd) => p.guest || String(r.answers?.[fd.id] ?? "").trim() !== "";
    // (someone not on Discord can't fill in their own, so the Council gets all of them, less the signature)
    const answerSteps = f.steps.filter((s) => s.fields.length && !isAgreement(s) && !(p.guest && s.id === "sign"))
      .map((s) => ({ ...s, fields: s.fields.filter(has) })).filter((s) => s.fields.length);
    const all = f.steps.filter((s) => s.fields.length).flatMap((s) => s.fields);
    const rules = { sealed: false, hidden: false, fields: {}, ...r.rules };
    rules.fields ??= {};
    let extra = (rules.extra ?? []).map((x) => ({ ...x }));

    const see = (fd) => '<label class="seewho"><span>Who can see</span><select name="see:' + esc(fd.id) + '" aria-label="Who can see ' + esc(cleanLabel(fd.label)) + '">' +
      '<option value="">Site-wide (' + esc(tierName(r.tiers[fd.id])) + ")</option>" +
      TIER_CHOICES.map(([t, l]) => '<option value="' + t + '"' + (rules.fields[fd.id] === t ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>";
    const row = (fd) => '<div class="frow">' + control({ ...fd, required: false, masked: r.maskDates, label: fd.label + (edited.has(fd.id) && !p.guest ? " · changed by the Council" : "") }, r.answers[fd.id]) + see(fd) + "</div>";
    const xrow = (x, i) => '<div class="xrow" data-i="' + i + '">' +
      '<input class="xl" type="text" maxlength="60" placeholder="Field name, e.g. Alias" value="' + esc(x.label) + '" aria-label="Field name">' +
      '<select class="xt" aria-label="Kind">' + XTYPES.map(([v, l]) => '<option value="' + v + '"' + (v === x.type ? " selected" : "") + ">" + l + "</option>").join("") + "</select>" +
      (x.type === "multiline" ? '<textarea class="xv" maxlength="4000" aria-label="Value">' + esc(x.value) + "</textarea>"
        : '<input class="xv" type="' + (x.type === "date" ? "date" : x.type === "number" ? "number" : x.type === "link" ? "url" : "text") + '" maxlength="500"' + (x.type === "link" ? ' placeholder="https://…" inputmode="url"' : "") + ' value="' + esc(x.value) + '" aria-label="Value">') +
      '<span class="xbtns"><span class="seefixed">Council only</span>' +
      '<button type="button" class="btn sm" data-mv="-1" aria-label="Move up" title="Move up"' + (i ? "" : " disabled") + ">↑</button>" +
      '<button type="button" class="btn sm" data-mv="1" aria-label="Move down" title="Move down"' + (i < extra.length - 1 ? "" : " disabled") + ">↓</button>" +
      '<button type="button" class="btn sm" data-xrm aria-label="Remove">✕</button></span></div>';

    view.innerHTML = '<div class="panel">' +
      '<div class="row" style="justify-content:space-between"><h2 style="margin:0">Edit ' + esc(p.callsign || p.callName || p.name) + "'s file</h2><a class=\"btn\" href=\"#file/" + esc(id) + '">Back to the file</a></div>' +
      (p.guest ? '<p class="note small">Not on Discord yet. Each answer has who can see it beside it. While the file is hidden, only the Council sees any of it.</p>' + groupPanel(p) + guestTools(p) + "</div>" :
      '<p class="note small">' + esc(p.name) + " · " + esc(p.tierLabel) + ". Each answer has who can see it beside it. Their signed intake is kept underneath, and CCN's copy isn't changed. If they later change a field themselves, theirs shows.</p>" + groupPanel(p) + "</div>") +
      '<form class="panel editfile" id="edit" novalidate style="margin-top:16px">' +
      "<h2>The whole file</h2>" +
      '<label class="tick"><input type="checkbox" name="sealed"' + (rules.sealed ? " checked" : "") + "> Seal the file: below the Council, only their name and clearance show</label>" +
      '<label class="tick"><input type="checkbox" name="hidden"' + (rules.hidden ? " checked" : "") + "> Hide them: off the roster and the schedule, and their file doesn't open below the Council</label>" +
      (answerSteps.length ? answerSteps.map((s) => "<h3>" + esc(s.label) + "</h3>" + s.fields.map(row).join("")).join("") : '<p class="note small">' + (r.onFile ? "No answers on file." : "No intake on file, so no answers yet.") + "</p>") +
      (r.agreements.length && r.onFile ? '<h3>Agreements</h3><div class="checks agreechecks">' + r.agreements.map((a) => '<label><input type="checkbox" name="agree" value="' + esc(a.step) + '"' + (a.signed ? " checked" : "") + "> " + esc(a.label) + "</label>").join("") + "</div>" : "") +
      '<h3>Council fields <span class="note small">your own, on this file: aliases, socials, last seen, anything</span></h3><div class="xrows" id="xrows"></div>' +
      '<div class="row xquick" id="xquick"></div>' +
      '<div class="row"><button type="button" class="btn sm" id="xadd">+ Add field</button></div>' +
      '<div class="row savebar"><button class="btn main" type="submit">Save</button><span class="note small" id="dirty"></span></div></form>';

    const ed = view.querySelector("#edit");
    if (p.guest) wireGuest(view.querySelector("#guest"), p);
    if (p.groups) groupSwitches(view.querySelector("#famset"), null, id); // saves by itself, apart from the form
    const xbox = ed.querySelector("#xrows");
    const readX = () => { for (const el of xbox.querySelectorAll(".xrow")) { const x = extra[+el.dataset.i]; x.label = el.querySelector(".xl").value; x.type = el.querySelector(".xt").value; x.value = el.querySelector(".xv").value; } };
    let drawX = () => {
      xbox.innerHTML = extra.map(xrow).join("") || '<p class="note small">None yet.</p>';
      for (const el of xbox.querySelectorAll(".xrow")) {
        const i = +el.dataset.i;
        el.querySelector(".xt").onchange = () => { readX(); drawX(); };
        el.querySelector("[data-xrm]").onclick = () => { readX(); extra.splice(i, 1); drawX(); mark(); };
        for (const b of el.querySelectorAll("[data-mv]")) b.onclick = () => {
          const to = i + +b.dataset.mv;
          readX(); [extra[i], extra[to]] = [extra[to], extra[i]]; drawX(); mark();
          // stay on the field that moved, so it can be pressed again
          const row = xbox.querySelector('.xrow[data-i="' + to + '"]');
          (row.querySelector('[data-mv="' + b.dataset.mv + '"]:enabled') ?? row.querySelector("[data-mv]:enabled"))?.focus();
        };
      }
    };
    // one click for the usual ones; a button goes once the file has that field
    const QUICK = [["Alias", "text"], ["Socials", "link"], ["Last seen", "date"], ["Vehicle", "text"], ["Workplace", "text"], ["Notes", "multiline"]];
    const drawQuick = () => {
      const have = new Set(extra.map((x) => x.label.trim().toLowerCase()));
      const left = QUICK.filter(([l]) => !have.has(l.toLowerCase()));
      ed.querySelector("#xquick").innerHTML = left.length ? '<span class="note small">Quick add:</span>' + left.map(([l, t]) => '<button type="button" class="btn sm" data-q="' + esc(l) + '" data-t="' + t + '">+ ' + esc(l) + "</button>").join("") : "";
    };
    ed.querySelector("#xquick").onclick = (e) => {
      const b = e.target.closest("[data-q]");
      if (!b) return;
      readX();
      extra.push({ label: b.dataset.q, type: b.dataset.t, value: "" });
      drawX(); mark();
      xbox.querySelector(".xrow:last-child .xv")?.focus();
    };
    const drawX0 = drawX;
    drawX = () => { drawX0(); drawQuick(); };
    drawX();
    ed.querySelector("#xadd").onclick = () => { readX(); extra.push({ label: "", type: "text", value: "" }); drawX(); xbox.querySelector(".xrow:last-child .xl")?.focus(); mark(); };
    const mark = () => { ed.querySelector("#dirty").textContent = "Unsaved changes"; };
    ed.addEventListener("input", mark);
    ed.addEventListener("change", mark);
    if (r.onFile) liveCounts(ed);

    ed.onsubmit = async (e) => {
      e.preventDefault();
      readX();
      const btn = ed.querySelector("[type=submit]");
      const done = [];
      // the answers and agreements
      const patch = {}, agreements = {};
      if (answerSteps.length) {
        const now = valuesOf(ed, answerSteps.flatMap((s) => s.fields));
        for (const [k, v] of Object.entries(now)) {
          const flat = Array.isArray(v) ? v.join(", ") : v.trim();
          if (flat !== String(r.answers[k] ?? "")) patch[k] = v;
        }
      }
      if (r.onFile) {
        for (const a of r.agreements) { const on = ed.querySelector('input[name="agree"][value="' + CSS.escape(a.step) + '"]').checked; if (on !== a.signed) agreements[a.step] = on; }
      }
      // who can see what
      const next = { sealed: ed.elements.sealed.checked, hidden: ed.elements.hidden.checked, fields: {} };
      for (const sel of ed.querySelectorAll(".seewho select")) { const k = sel.name.slice(4); if ((sel.value || null) !== (rules.fields[k] ?? null)) next.fields[k] = sel.value || null; }
      const rulesChanged = next.sealed !== Boolean(rules.sealed) || next.hidden !== Boolean(rules.hidden) || Object.keys(next.fields).length;
      // the Council's fields
      const keepX = extra.filter((x) => x.label.trim() || String(x.value).trim());
      if (keepX.some((x) => !x.label.trim())) return say(ed, "Give every Council field a name, or remove it.", false);
      const xChanged = JSON.stringify(keepX.map(({ label, type, value }) => [label.trim(), type, value])) !== JSON.stringify((rules.extra ?? []).map(({ label, type, value }) => [label, type, value]));
      if (!Object.keys(patch).length && !Object.keys(agreements).length && !rulesChanged && !xChanged) return say(ed, "Nothing changed.", true);
      btn.disabled = true;
      try {
        if (Object.keys(patch).length) { await sendPatch("council.file.save", patch, { id }); for (const [k, v] of Object.entries(patch)) r.answers[k] = Array.isArray(v) ? v.join(", ") : v.trim(); done.push("answers"); }
        if (Object.keys(agreements).length) { await ask("council.file.save", { id, agreements }); for (const a of r.agreements) if (a.step in agreements) a.signed = agreements[a.step]; done.push("agreements"); }
        if (rulesChanged) { const x = await ask("council.rules.save", { id, rules: next }); Object.assign(rules, { sealed: false, hidden: false, fields: {} }, x.rules); done.push("who can see it"); }
        if (xChanged) { const x = await ask("council.extra.save", { id, extra: keepX }); rules.extra = x.extra; extra = x.extra.map((y) => ({ ...y })); drawX(); done.push("Council fields"); }
        ed.querySelector("#dirty").textContent = "";
        say(ed, "Saved: " + done.join(", ") + ".", true);
      } catch (err) { say(ed, (done.length ? "Saved " + done.join(", ") + ", then: " : "") + err.message, false); }
      btn.disabled = false;
    };
  }

  // ---------- someone who isn't on Discord yet ----------
  // Their name, moving the file to them once they join, and deleting it. Each has its own button, apart from the form.
  const guestTools = (p) => '<div id="guest"><h3>Name</h3><div class="row"><input type="text" id="gname" maxlength="80" aria-label="Name" value="' + esc(p.name) + '"><button type="button" class="btn sm" id="grename">Rename</button></div>' +
    '<h3>Link to their Discord</h3><p class="note small">Moves this file to their account. If they aren\'t in the server yet, fill in their ID: the file waits here and links itself once they\'ve joined and have a tier. The answers here become Council fields on it, which only the Council sees; they fill in their own intake.</p>' +
    '<div class="row"><select id="gto" aria-label="Member"><option value="">Pick a member</option></select><span class="note small">or</span><input type="text" id="gid" inputmode="numeric" maxlength="25" autocomplete="off" placeholder="Discord user ID" aria-label="Their Discord user ID"></div>' +
    '<p class="note small">In Discord, turn on Developer Mode (Settings, Advanced), then right-click them and Copy User ID.</p>' +
    (p.joins ? '<p id="gwait">Waiting for <b>' + esc(p.joins.name) + "</b> (" + esc(p.joins.id) + ') to join. <button type="button" class="btn sm" id="gstop">Stop waiting</button></p>' : "") +
    '<div class="row"><button type="button" class="btn sm" id="glink">Link the file to them</button><button type="button" class="btn sm" id="gdrop">Delete this file</button></div></div>';
  function wireGuest(box, p) {
    const $ = (s) => box.querySelector(s), to = $("#gto"), uid = $("#gid");
    to.onchange = () => { if (to.value) uid.value = ""; };
    uid.oninput = () => { if (uid.value) to.value = ""; };
    uid.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#glink").click(); } }; // not the form around it
    people().then((all) => { to.insertAdjacentHTML("beforeend", all.filter((x) => !x.guest).map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + "</option>").join("")); }).catch(() => {});
    const redraw = (text) => { box.outerHTML = guestTools(p); const el = view.querySelector("#guest"); wireGuest(el, p); say(el, text, true); };
    const run = (btn, job) => async () => { btn.disabled = true; try { await job(); } catch (err) { say(box, err.message, false); } btn.disabled = false; };
    $("#grename").onclick = run($("#grename"), async () => {
      const r = await ask("council.guest.rename", { id: p.id, name: $("#gname").value });
      p.name = $("#gname").value = r.name; changed();
      say(box, "Renamed.", true);
    });
    $("#glink").onclick = run($("#glink"), async () => {
      const id = uid.value.trim() || to.value;
      if (!id) return say(box, "Pick who they are, or fill in their Discord user ID.", false);
      if (!/^\d{15,25}$/.test(id)) return say(box, "That isn't a Discord user ID. It's a long number, 17 to 20 digits.", false);
      let who; // the name behind the ID, so a wrong digit is seen before anything moves
      try { who = await ask("council.guest.who", { id: p.id, to: id }); }
      catch (err) { if (err.status !== 400 || uid.value.trim()) throw err.status === 400 ? new Error("Core Systems needs its update before this works. Pick them from the list for now.") : err; who = { name: to.selectedOptions[0].textContent, listed: true }; }
      if (who.inServer === false) {
        if (!confirm(who.name + " isn't in the server yet. Keep " + p.name + "'s file waiting for them? It links to their account by itself once they've joined and have a clearance level.")) return;
        p.joins = (await ask("council.guest.wait", { id: p.id, to: id })).joins;
        return redraw("The file is waiting for " + p.joins.name + ".");
      }
      if (!confirm("Link " + p.name + "'s file to " + who.name + (who.tierLabel ? " (" + who.tierLabel + ")" : "") + "? It moves to their account, and this can't be undone." + (who.listed ? "" : " They have no clearance yet, so the file won't be on the roster until they get one."))) return;
      const r = await ask("council.guest.link", { id: p.id, to: id });
      changed(); go(who.listed ? "#file/" + r.id : "#roster");
    });
    if (p.joins) $("#gstop").onclick = run($("#gstop"), async () => { await ask("council.guest.wait", { id: p.id, to: null }); p.joins = null; redraw("It isn't waiting any more."); });
    $("#gdrop").onclick = run($("#gdrop"), async () => {
      if (!confirm("Delete " + p.name + "'s file? This can't be undone.")) return;
      await ask("council.guest.remove", { id: p.id });
      changed(); go("#roster");
    });
  }

  return { drawBar, fieldsView, editView };
}
