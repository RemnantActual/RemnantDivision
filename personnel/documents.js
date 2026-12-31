// The Documents tab: what the Council files, each with a classification level from 0 to 5.
//   #documents           the list
//   #documents/12        one document, stamped with its level
//   #documents/new       file one, and #documents/edit-12 change one (the Council)
// Level 0 is public, so this works without signing in too. What's above you comes from Core Systems as a level and nothing
// else (lib/personnel/documents.js): there is no title hidden in this page to find.

const LEVEL = ["randoms", "level1", "cognizants", "level3", "trustedFew", "council"]; // the colours in style.css
const number = (id) => `RD-DOC-${String(id).padStart(3, "0")}`;
const whoReads = (n) => (n === 0 ? "Public" : n === 5 ? "Level 5 only" : `Level ${n} and up`);
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function documentViews({ ask, fits, esc, say, view, loading, failed, manage }) {
  const tag = (n) => `<span class="tier ${LEVEL[n]}">Level ${n}</span>`;
  const back = `<p class="small"><a href="#documents">← All documents</a></p>`;

  async function list() {
    loading("Opening the documents");
    let r;
    try { r = await ask("docs"); } catch (e) { return failed(e); }
    const live = r.docs.filter((d) => !d.removed), gone = r.docs.filter((d) => d.removed), sealed = live.filter((d) => d.sealed).length;
    const row = (d) => (d.sealed
      ? `<li class="doc shut">${tag(d.level)}<b>Sealed document</b><span>${whoReads(d.level)}</span></li>`
      : `<li><a class="doc" href="#documents/${Number(d.id)}">${tag(d.level)}<b>${esc(d.title)}</b><span>${number(d.id)}</span></a></li>`);
    view.innerHTML = `<div class="row dochead"><h2>Documents <span class="note small">${live.length}</span></h2>${r.canAdd ? `<a class="btn sm" href="#documents/new">+ File a document</a>` : ""}</div>
      ${live.length ? `<ul class="docs">${live.map(row).join("")}</ul>` : `<p class="note">Nothing filed yet.</p>`}
      ${sealed ? `<p class="note small">🔒 ${sealed} sealed above your clearance.</p>` : ""}
      ${gone.length ? `<details class="more"><summary>Taken down (${gone.length})</summary><ul class="docs">${gone.map(row).join("")}</ul></details>` : ""}`;
  }

  async function open(id) {
    loading("Opening the document");
    let r;
    try { r = await ask("doc", { id }); } catch (e) {
      if (e.status !== 403 && e.status !== 404) return failed(e);
      view.innerHTML = `${back}<article class="paper shut"><p class="stamp">${e.status === 403 ? "Sealed" : "Not found"}</p><p>${esc(e.message)}</p></article>`;
      return;
    }
    const d = r.doc, colour = LEVEL[d.level];
    view.innerHTML = `${back}<article class="paper">
      <p class="band tier ${colour}">Classification: Level ${d.level}</p>
      <div class="sheet"><div class="papertop"><div><p class="kicker">${number(d.id)}</p><h2>${esc(d.title)}</h2>
        <p class="note small">Filed ${d.by ? `by ${esc(d.by)}, ` : ""}${esc(day(d.at))}${d.edited ? ` · edited ${esc(day(d.edited))}` : ""}${d.removed ? " · taken down" : ""}</p></div>
        <p class="stamp tier ${colour}" aria-hidden="true">Level ${d.level}<small>${d.level === 0 ? "Public" : d.level === 5 ? "only" : "and up"}</small></p></div>
      <div class="doctext"></div></div>
      <p class="band tier ${colour}" aria-hidden="true">Classification: Level ${d.level}</p></article>
      ${r.canEdit ? `<div class="row docacts"><a class="btn sm" href="#documents/edit-${Number(d.id)}">Edit</a><button class="btn sm" type="button" id="down">${d.removed ? "Put back" : "Take down"}</button></div>` : ""}`;
    view.querySelector(".doctext").textContent = d.text;
    view.querySelector("#down")?.addEventListener("click", async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await ask("council.doc.remove", { id: d.id, on: !d.removed }); location.hash = "#documents"; }
      catch (err) { b.disabled = false; say(view, err.message, false); }
    });
  }

  // A long text goes in as many pieces as its requests need to fit in a message each.
  async function send(base, text) {
    for (let size = 3000; size >= 150; size = Math.floor(size / 2)) {
      const pieces = [];
      for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size));
      const batch = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      const reqs = pieces.map((t, part) => (pieces.length === 1 ? { ...base, text: t } : { ...base, text: t, batch, part, parts: pieces.length }));
      if (!(await Promise.all(reqs.map((q) => fits({ op: "council.doc.save", ...q })))).every(Boolean)) continue;
      let r;
      for (const q of reqs) r = await ask("council.doc.save", q);
      return r;
    }
    throw new Error("That's too long to send.");
  }

  async function edit(id = null) {
    let d = { title: "", text: "", level: null };
    if (id != null) {
      loading("Opening the document");
      try { d = (await ask("doc", { id })).doc; } catch (e) { return failed(e); }
    }
    view.innerHTML = `<p class="small"><a href="${id == null ? "#documents" : `#documents/${id}`}">← Back</a></p><form class="panel" novalidate><h2>${id == null ? "File a document" : `Edit ${number(id)}`}</h2>
      <label class="f"><span>Title</span><input type="text" name="title" maxlength="100" autocomplete="off"></label>
      <label class="f"><span>Classification level</span><select name="level"><option value="">Pick a level</option>${LEVEL.map((_, n) => `<option value="${n}">Level ${n}: ${n === 0 ? "public, anyone can read it without signing in" : n === 5 ? "the Council only" : `Clearance Level ${n} and up`}</option>`).join("")}</select></label>
      <label class="f"><span>Text</span><textarea name="text" rows="16" maxlength="30000"></textarea></label>
      <p class="note small">Anyone below the level sees only "Sealed document" and the level. They don't get the title.</p>
      <div class="row"><button class="btn main" type="submit">${id == null ? "File it" : "Save"}</button></div></form>`;
    const el = view.querySelector("form"), f = el.elements;
    f.title.value = d.title; f.text.value = d.text; f.level.value = d.level ?? "";
    el.onsubmit = async (e) => {
      e.preventDefault();
      if (!f.title.value.trim()) return say(el, "Give it a title.", false);
      if (f.level.value === "") return say(el, "Pick a classification level.", false);
      if (!f.text.value.trim()) return say(el, "Write something in it first.", false);
      const b = el.querySelector("[type=submit]");
      b.disabled = true; say(el, "Filing it. A long document takes a little while.", true);
      try {
        const r = await send({ ...(id == null ? {} : { id }), title: f.title.value, level: Number(f.level.value) }, f.text.value);
        if (view.isConnected) location.hash = `#documents/${r.id}`;
      } catch (err) { b.disabled = false; say(el, err.message, false); }
    };
  }

  return {
    page(arg) {
      if (/^\d{1,9}$/.test(arg ?? "")) return open(Number(arg));
      if (manage && arg === "new") return edit();
      const m = manage && /^edit-(\d{1,9})$/.exec(arg ?? "");
      return m ? edit(Number(m[1])) : list();
    }
  };
}
