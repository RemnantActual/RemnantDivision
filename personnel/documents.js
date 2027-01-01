// The Documents tab: what the Council files, each with a classification level from 0 to 5.
//   #documents           the list
//   #documents/12        one document, stamped with its level
//   #documents/new       file one, and #documents/edit-12 change one (the Council): docedit.js, loaded when it's wanted
// Level 0 is public, so this works without signing in too. What's above you comes from Core Systems as a level and nothing
// else (lib/personnel/documents.js): there is no title hidden in this page to find, and no words behind a black bar.
import { draw, h, sealedFile, whenNear } from "./docview.js?v=1";
import { toDiscord } from "./docfmt.js?v=1";

const LEVEL = ["randoms", "level1", "cognizants", "level3", "trustedFew", "council"]; // the colours in style.css
const number = (id) => `RD-DOC-${String(id).padStart(3, "0")}`;
const whoReads = (n) => (n === 0 ? "Public" : n === 5 ? "Level 5 only" : `Level ${n} and up`);
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const PIECE = 4 * 1024 * 1024; // as in Core Systems
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain;charset=utf-8", md: "text/plain;charset=utf-8" };
export const isPicture = (t) => t === "png" || t === "jpg" || t === "webp";
export const sizeOf = (n) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// A document on paper. d: { level, title, kicker, line, text, fmt, files }   open: async (file, progress) -> its bytes
export function paper(d, open) {
  const colour = LEVEL[d.level], urls = new Map();
  const url = (f) => { if (!urls.has(f.id)) urls.set(f.id, open(f).then((b) => URL.createObjectURL(new Blob([b], { type: MIME[f.type] })))); return urls.get(f.id).catch((e) => { urls.delete(f.id); throw e; }); };
  const byId = new Map(d.files.filter((f) => f.id).map((f) => [f.id, f]));
  const text = d.fmt ? draw(d.text, { picture: (id) => url(byId.get(id)), names: (id) => byId.get(id)?.name }) : h("div", { class: "doctext" });
  if (!d.fmt) text.textContent = d.text;
  const attached = d.files.filter((f) => !f.inline);
  return h("article", { class: "paper" },
    h("p", { class: `band tier ${colour}` }, `Classification: Level ${d.level}`),
    h("div", { class: "sheet" },
      h("div", { class: "papertop" }, h("div", {}, h("p", { class: "kicker" }, d.kicker), h("h2", {}, d.title), h("p", { class: "note small" }, d.line)),
        h("p", { class: `stamp tier ${colour}`, "aria-hidden": "true" }, `Level ${d.level}`, h("small", {}, d.level === 0 ? "Public" : d.level === 5 ? "only" : "and up"))),
      d.text ? text : null,
      attached.length ? h("section", { class: "files", "aria-label": "Attached files" }, h("h3", {}, attached.length === 1 ? "Attached file" : "Attached files"), attached.map((f) => (f.sealed ? sealedFile(f.level) : attachment(f, d.level, url, open)))) : null),
    h("p", { class: `band tier ${colour}`, "aria-hidden": "true" }, `Classification: Level ${d.level}`));
}
function attachment(f, level, url, open) {
  const note = h("p", { class: "note small", role: "status", hidden: true }), view = h("div", { class: "fileview" });
  const tell = (t) => { note.textContent = t; note.hidden = !t; };
  const get = h("button", { type: "button", class: "btn sm", "aria-label": `Download ${f.name}` }, "Download");
  get.onclick = async () => {
    get.disabled = true; tell("Getting the file");
    try { const a = h("a", { href: await url(f), download: f.name }); document.body.append(a); a.click(); a.remove(); tell(""); } catch (e) { tell(e.message || "The file couldn't be opened."); }
    get.disabled = false;
  };
  const show = async () => {
    if (f.type === "pdf") {
      view.replaceChildren(h("p", { class: "loading" }, "Opening the PDF"));
      try { const bytes = await open(f, (p) => { if (p) view.firstChild.textContent = `Opening the PDF ${Math.round(p * 100)}%`; }); await (await import("./docpdf.js?v=1")).readPdf(view, bytes, f.name); }
      catch (e) { view.replaceChildren(h("p", { class: "note" }, e.status ? e.message : "This PDF can't be shown here. You can still download it.")); }
    } else {
      view.replaceChildren(h("p", { class: "loading" }, "Opening the picture"));
      try { const img = new Image(); img.alt = f.name; img.src = await url(f); await img.decode(); view.replaceChildren(img); } catch (e) { view.replaceChildren(h("p", { class: "note" }, e.status ? e.message : "The picture couldn't be shown.")); }
    }
  };
  if (f.type === "pdf" || isPicture(f.type)) whenNear(view, show);
  return h("div", { class: "file" }, h("div", { class: "filerow" }, h("span", { class: "kind" }, f.type), h("div", { class: "filename" }, h("b", {}, f.name), h("span", { class: "note small" }, sizeOf(f.size))), f.level > level ? h("span", { class: `tier ${LEVEL[f.level]}` }, `Level ${f.level}`) : null, get), note, view);
}

const kept = new Map(); // files already fetched, while the page is open: id -> bytes
export function documentViews({ ask, fits, esc, say, view, loading, failed, manage }) {
  const tag = (n) => `<span class="tier ${LEVEL[n]}">Level ${n}</span>`;
  const back = `<p class="small"><a href="#documents">← All documents</a></p>`;

  // A file's bytes, piece by piece. Core Systems checks who's asking for each one.
  const opener = (doc) => async (f, progress = () => {}) => {
    if (kept.has(f.id)) return kept.get(f.id);
    const all = new Uint8Array(f.size);
    for (let part = 0; part * PIECE < f.size; part++) {
      progress((part * PIECE) / f.size);
      const { bytes } = await ask("doc.file", { id: doc, f: f.id, part }, null, { big: true });
      all.set(bytes, part * PIECE);
    }
    kept.set(f.id, all);
    return all;
  };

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
    const d = { fmt: 0, files: [], ...r.doc };
    view.innerHTML = back;
    view.append(paper({ ...d, kicker: number(d.id), line: `Filed ${d.by ? `by ${d.by}, ` : ""}${day(d.at)}${d.edited ? ` · edited ${day(d.edited)}` : ""}${d.removed ? " · taken down" : ""}` }, opener(d.id)));
    const acts = h("div", { class: "row docacts" });
    if (d.text) acts.append(h("button", { type: "button", class: "btn sm", "aria-expanded": "false", on: { click: (e) => copyPanel(e.currentTarget, d) } }, "Copy for Discord"));
    if (r.canEdit) {
      acts.append(h("a", { class: "btn sm", href: `#documents/edit-${Number(d.id)}` }, "Edit"));
      const down = h("button", { class: "btn sm", type: "button" }, d.removed ? "Put back" : "Take down");
      down.onclick = async () => {
        down.disabled = true;
        try { await ask("council.doc.remove", { id: d.id, on: !d.removed }); location.hash = "#documents"; } catch (err) { down.disabled = false; say(view, err.message, false); }
      };
      acts.append(down);
    }
    view.append(acts);
  }

  // The document as Discord messages. Redactions are solid bars unless you ask for the words you can read.
  function copyPanel(button, d) {
    const was = view.querySelector(".copyout");
    button.setAttribute("aria-expanded", String(!was));
    if (was) return was.remove();
    const box = h("section", { class: "panel copyout", "aria-label": "Copy for Discord" }), out = h("div");
    const fill = (reveal) => {
      const { parts, changed } = d.fmt ? toDiscord(d.text, { reveal }) : toDiscord(d.text.replace(/[⟦⟧]/g, "\\$&"));
      out.replaceChildren(h("p", { class: "note small" }, parts.length === 1 ? "One message." : `${parts.length} messages, in order, each within Discord's 2,000 characters.`),
        ...(changed.length ? [h("p", { class: "note small" }, "Discord can't show everything here, so: "), h("ul", { class: "note small" }, changed.map((c) => h("li", {}, c)))] : []),
        h("div", { class: "row" }, parts.map((p, i) => {
          const b = h("button", { type: "button", class: "btn sm" }, parts.length === 1 ? "Copy" : `Copy ${i + 1} of ${parts.length}`), was = b.textContent;
          b.onclick = async () => { try { await navigator.clipboard.writeText(p); b.textContent = `Copied${parts.length === 1 ? "" : ` ${i + 1}`} ✓`; } catch { box.append(h("textarea", { rows: 6, "aria-label": "Copy this yourself" }, p)); b.textContent = was; } };
          return b;
        })));
    };
    box.append(h("h3", {}, "Copy for Discord"));
    if (/⟦[1-5]\|/.test(d.fmt ? d.text : "")) box.append(h("label", { class: "tick" }, h("input", { type: "checkbox", on: { change: (e) => fill(e.target.checked) } }), " Include the redacted words I can read"));
    box.append(out); fill(false);
    button.closest(".docacts").after(box);
  }

  async function edit(id = null) {
    let d = { title: "", text: "", level: null, fmt: 1, files: [] };
    loading(id == null ? "Opening the editor" : "Opening the document");
    let editor;
    try {
      const [m, r, all] = await Promise.all([import("./docedit.js?v=1"), id == null ? null : ask("doc", { id }), ask("docs")]);
      // a bot from before redactions would keep the words as plain text
      if (!all.rich) throw new Error("Core Systems isn't up to date yet, so documents can't be written here. Try again later.");
      editor = m.editor; if (r) d = { files: [], fmt: 0, ...r.doc };
    } catch (e) { return failed(e); }
    editor(view, { id, doc: d, number: id == null ? null : number(id), ask, fits, open: opener(id), LEVEL, done: (to) => { if (view.isConnected) location.hash = `#documents/${to}`; } });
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
