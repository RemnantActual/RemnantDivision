// The Council's tools on the Personnel page.
//   #council          who sees each field of every file, site-wide
//   #edit/<id>        change any answer on a member's file, their agreements, and who may see that file
//   the View as bar   see the site as a tier or as one member would (read only), from any page
// Core Systems checks every one of these is from the Council (lib/personnel/ops.js).

const AS = "pw-as";
export const viewingAs = () => { try { return JSON.parse(sessionStorage.getItem(AS) || "null"); } catch { return null; } };
const setViewingAs = (v) => (v ? sessionStorage.setItem(AS, JSON.stringify(v)) : sessionStorage.removeItem(AS));

const TIER_CHOICES = [["cognizants", "Cognizants"], ["trustedFew", "Trusted Few"], ["council", "Council only"]];
const tierName = (t) => TIER_CHOICES.find(([k]) => k === t)?.[1] ?? "Council only";

export function councilViews(h) {
  const { ask, esc, say, view, loading, failed, form, fieldsOf, control, valuesOf, liveCounts, sendPatch, isAgreement, cleanLabel, render } = h;

  const go = (hash) => (location.hash === hash ? render() : (location.hash = hash)); // the hashchange draws it

  // ---------- View as ----------
  // Drawn under the tabs for the Council. The choice lasts until changed or the tab is closed.
  async function drawBar(bar, people) {
    const v = viewingAs();
    bar.hidden = false;
    bar.innerHTML = `<label>View as <select id="as">
        <option value="">Myself (Council)</option>
        <optgroup label="A tier">${[["cognizants", "Cognizants"], ["trustedFew", "Trusted Few"], ["randoms", "Randoms/Vetting"]].map(([t, l]) => `<option value="tier:${t}">${l}</option>`).join("")}</optgroup>
        <optgroup label="A member">${(people ?? []).map((p) => `<option value="id:${esc(p.id)}">${esc(p.name)}</option>`).join("")}</optgroup>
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
        go(r.me.canRoster ? "#roster" : as.tier ? "#roster" : "#me");
      } catch (e) { sel.disabled = false; alert(e.message); }
    };
    bar.querySelector("#asoff")?.addEventListener("click", () => { setViewingAs(null); go(location.hash || "#roster"); });
  }

  // ---------- site-wide field visibility ----------
  async function fieldsView() {
    loading("Opening the Council's settings");
    let f, r;
    try { [f, r] = await Promise.all([form(), ask("council.fields")]); } catch (e) { return failed(e); }
    const changed = new Set(r.changed);
    const steps = f.steps.filter((s) => s.fields.some((fd) => fd.id in r.tiers));
    view.innerHTML = `<form class="panel" novalidate><h2>Who sees each field</h2>
      <p class="note small">For everyone's file. A member always sees all of their own file, and the Council sees everything. Below that, a field shows to the tier set here and the tiers above it. One member's file can have its own rules (open their file, then Edit file).</p>
      ${steps.map((s) => `<h3>${esc(s.label)}</h3><div class="vis">${s.fields.filter((fd) => fd.id in r.tiers).map((fd) => `
        <label><span>${esc(cleanLabel(fd.label))}${changed.has(fd.id) ? ` <em>changed</em>` : ""}</span>
          <select name="${esc(fd.id)}">${TIER_CHOICES.map(([t, l]) => `<option value="${t}"${r.tiers[fd.id] === t ? " selected" : ""}>${l}</option>`).join("")}</select></label>`).join("")}</div>`).join("")}
      <div class="row" style="margin-top:18px"><button class="btn main" type="submit">Save</button></div></form>`;
    const el = view.querySelector("form");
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
  async function editView(id) {
    loading("Opening the file for editing");
    let f, r;
    try { [f, r] = await Promise.all([form(), ask("council.file", { id })]); } catch (e) { return failed(e); }
    const p = r.person;
    const edited = new Set(r.councilEdited);
    const answerSteps = f.steps.filter((s) => s.fields.length);
    const all = answerSteps.flatMap((s) => s.fields);
    const rules = { sealed: false, hidden: false, fields: {}, ...r.rules };
    rules.fields ??= {};

    view.innerHTML = `<div class="panel">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Edit ${esc(p.callsign || p.callName || p.name)}'s file</h2><a class="btn" href="#file/${esc(id)}">Back to the file</a></div>
      <p class="note small">${esc(p.name)} · ${esc(p.tierLabel)}. Changes show on their file at once. Their signed intake is kept underneath, and CCN's copy isn't changed. If they later change a field themselves, theirs shows.</p>
    </div>
    ${r.onFile ? `<form class="panel" id="answers" novalidate style="margin-top:16px"><h2>Answers</h2>
      ${answerSteps.map((s) => `<h3>${esc(s.label)}</h3>${s.fields.map((fd) => control({ ...fd, required: false, label: fd.label + (edited.has(fd.id) ? " · changed by the Council" : "") }, r.answers[fd.id])).join("")}`).join("")}
      <h3>Agreements</h3>
      <div class="checks agreechecks">${r.agreements.map((a) => `<label><input type="checkbox" name="agree" value="${esc(a.step)}"${a.signed ? " checked" : ""}> ${esc(a.label)}</label>`).join("")}</div>
      <div class="row" style="margin-top:18px"><button class="btn main" type="submit">Save answers</button></div></form>`
      : `<div class="panel" style="margin-top:16px"><p class="note">No intake on file, so there are no answers to change yet. Who may see the file can still be set below.</p></div>`}
    <form class="panel" id="rules" novalidate style="margin-top:16px"><h2>Who can see this file</h2>
      <label class="tick"><input type="checkbox" name="sealed"${rules.sealed ? " checked" : ""}> Seal the file: below the Council, only their name and tier show</label>
      <label class="tick"><input type="checkbox" name="hidden"${rules.hidden ? " checked" : ""}> Hide them: off the roster and the schedule, and their file doesn't open below the Council</label>
      <h3>Field by field</h3>
      <p class="note small">Overrides the site-wide setting for this file only.</p>
      <div class="vis">${all.map((fd) => `<label><span>${esc(cleanLabel(fd.label))}</span><select name="${esc(fd.id)}">
        <option value="">Site-wide (${esc(tierName(r.tiers[fd.id]))})</option>${TIER_CHOICES.map(([t, l]) => `<option value="${t}"${rules.fields[fd.id] === t ? " selected" : ""}>${l}</option>`).join("")}</select></label>`).join("")}</div>
      <div class="row" style="margin-top:18px"><button class="btn main" type="submit">Save who can see it</button></div></form>`;

    const ans = view.querySelector("#answers");
    if (ans) {
      liveCounts(ans);
      ans.onsubmit = async (e) => {
        e.preventDefault();
        const now = valuesOf(ans, all), patch = {};
        for (const [k, v] of Object.entries(now)) {
          const flat = Array.isArray(v) ? v.join(", ") : v.trim();
          if (flat !== String(r.answers[k] ?? "")) patch[k] = v;
        }
        const agreements = {};
        for (const a of r.agreements) { const on = ans.querySelector(`input[name="agree"][value="${CSS.escape(a.step)}"]`).checked; if (on !== a.signed) agreements[a.step] = on; }
        if (!Object.keys(patch).length && !Object.keys(agreements).length) return say(ans, "Nothing changed.", true);
        const btn = ans.querySelector("[type=submit]"); btn.disabled = true;
        try {
          if (Object.keys(patch).length) await sendPatch("council.file.save", patch, { id });
          if (Object.keys(agreements).length) await ask("council.file.save", { id, agreements });
          for (const [k, v] of Object.entries(patch)) r.answers[k] = Array.isArray(v) ? v.join(", ") : v.trim();
          for (const a of r.agreements) if (a.step in agreements) a.signed = agreements[a.step];
          say(ans, "Saved.", true);
        } catch (err) { say(ans, err.message, false); }
        btn.disabled = false;
      };
    }
    const ru = view.querySelector("#rules");
    ru.onsubmit = async (e) => {
      e.preventDefault();
      const next = { sealed: ru.elements.sealed.checked, hidden: ru.elements.hidden.checked, fields: {} };
      for (const s of ru.querySelectorAll(".vis select")) if ((s.value || null) !== (rules.fields[s.name] ?? null)) next.fields[s.name] = s.value || null;
      const btn = ru.querySelector("[type=submit]"); btn.disabled = true;
      try {
        const x = await ask("council.rules.save", { id, rules: next });
        Object.assign(rules, { sealed: false, hidden: false, fields: {} }, x.rules);
        say(ru, "Saved.", true);
      } catch (err) { say(ru, err.message, false); }
      btn.disabled = false;
    };
  }

  return { drawBar, fieldsView, editView };
}
