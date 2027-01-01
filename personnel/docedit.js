// The Council's document editor: the text with its toolbar, redactions, pictures and files, a preview drawn by the same code as the
// finished page (and cut for a reader by the same code as Core Systems), and the questions worth asking before it's saved.
import { scan, review, dropFull, readerCopy, pictures } from "./docfmt.js?v=1";
import { h } from "./docview.js?v=1";
import { paper, PIECE, isPicture, sizeOf } from "./documents.js?v=2";

const TEXT_MAX = 30000, FILE_MAX = 10 * 1024 * 1024, FILES_MAX = 10;
const ACCEPT = ".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp";
const NOTES = {
  signed: "This PDF was digitally signed. Taking its details out broke that signature, so it won't verify any more.",
  changes: "This Word file has tracked changes in it. Anyone who downloads it can see what was added and deleted.",
  comments: "This file has comments in it. Anyone who opens it can read them."
};
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function editor(view, { id, doc, number, ask, fits, open, LEVEL, done }) {
  let files = doc.files.map((f) => ({ ...f })), busy = 0, saving = false, dirty = false, token = 0;
  const local = new Map(); // id -> bytes, for files added here
  const $ = (tag, set, ...kids) => h(tag, set, ...kids);
  const btn = (label, title, run, cls = "") => $("button", { type: "button", class: `tool ${cls}`, title, "aria-label": title, on: { click: run } }, label);

  // ---------- the form ----------
  const title = $("input", { type: "text", name: "title", maxlength: "100", autocomplete: "off" }); title.value = doc.title;
  const level = $("select", { name: "level" }, $("option", { value: "" }, "Pick a level"), LEVEL.map((_, n) => $("option", { value: String(n) }, `Level ${n}: ${n === 0 ? "public, anyone can read it without signing in" : n === 5 ? "the Council only" : `Clearance Level ${n} and up`}`)));
  level.value = doc.level ?? "";
  const ta = $("textarea", { name: "text", rows: "18", spellcheck: "true", "aria-describedby": "doccount" }); ta.value = doc.text;
  const count = $("span", { class: "count", id: "doccount" }), trouble = $("p", { class: "msg bad", role: "status", hidden: true });
  const red = $("div", { class: "redbox", hidden: true }), ask2 = $("div", { class: "askbox", hidden: true });
  const fileBox = $("div", { class: "upfiles" }), importNote = $("p", { class: "note small", role: "status", hidden: true });
  const look = $("div", { class: "lookbox", hidden: true }), review2 = $("div", { class: "panel checkbox", hidden: true, tabindex: "-1" });
  const send = $("button", { class: "btn main", type: "submit" }, id == null ? "File it" : "Save"), status = $("p", { class: "msg", role: "status", hidden: true });
  const lv = () => (level.value === "" ? null : Number(level.value));
  const tell = (t, ok = false) => { status.textContent = t; status.className = `msg ${ok ? "ok" : "bad"}`; status.hidden = !t; };

  // Typing through the browser's own editing, so Ctrl+Z takes back anything a button did.
  let tapping = false; // while the phone's tap-to-redact is open: no keyboard, and it has an Undo of its own
  function put(text, a = ta.selectionStart, b = ta.selectionEnd, from = null, to = null) {
    if (tapping) { ta.setRangeText(text, a, b); return changed(); }
    ta.focus(); ta.setSelectionRange(a, b);
    const ok = text === "" ? a === b || document.execCommand("delete") : document.execCommand("insertText", false, text);
    if (!ok || ta.value.slice(a, a + text.length) !== text) { ta.setRangeText(text, ta.selectionStart === a ? a : a, ta.value.length >= b ? b : a, "end"); }
    ta.setSelectionRange(a + (from ?? text.length), a + (to ?? from ?? text.length));
    changed();
  }
  const sel = () => [ta.selectionStart, ta.selectionEnd, ta.value.slice(ta.selectionStart, ta.selectionEnd)];
  const wrap = (x, y = x, words = "text") => () => {
    const [a, b, t] = sel(), v = ta.value;
    if (t && v.slice(a - x.length, a) === x && v.slice(b, b + y.length) === y) return put(t, a - x.length, b + y.length, 0, t.length);
    const lead = /^\s*/.exec(t)[0], tail = t.trim() ? /\s*$/.exec(t)[0] : "", mid = t.trim() || words;
    put(`${lead}${x}${mid}${y}${tail}`, a, b, lead.length + x.length, lead.length + x.length + mid.length);
  };
  const lines = (f) => () => { // does something to each line that's selected
    const [a, b] = sel(), v = ta.value, s = v.lastIndexOf("\n", a - 1) + 1, n = v.indexOf("\n", Math.max(a, b - (v[b - 1] === "\n" && b > a ? 1 : 0))), e = n < 0 ? v.length : n;
    const t = v.slice(s, e).split("\n").map(f).join("\n");
    put(t, s, e, 0, t.length);
  };
  const before = (p, strip = /^(#{1,3} |-# |> |[-*] |\d+\. |\[[ xX]\] )/) => lines((l, i) => { const m = typeof p === "function" ? p(i) : p; return l.startsWith(m) ? l.slice(m.length) : m + l.replace(strip, ""); });
  const block = (t, from, to) => () => { // on lines of its own
    const [a, b] = sel(), v = ta.value, x = a && v[a - 1] !== "\n" ? "\n" : "", y = v[b] !== undefined && v[b] !== "\n" ? "\n" : "";
    put(x + t + y, a, b, x.length + (from ?? t.length), x.length + (to ?? from ?? t.length));
  };
  const link = () => { const [a, b, t] = sel(); if (/^https?:\/\/\S+$/.test(t)) put(`[text](${t})`, a, b, 1, 5); else { const w = t || "text"; put(`[${w}](https://)`, a, b, w.length + 3, w.length + 11); } };
  const codeBlock = () => { const [, , t] = sel(); block(`\`\`\`\n${t || "code"}\n\`\`\``, 4, 4 + (t || "code").length)(); };
  const signature = block(":: ____________________ :: ____________________ ::\n:: NAME :: NAME ::");
  const table = block("| Heading | Heading |\n|---|---|\n| Text | Text |\n| Text | Text |", 2, 9);
  function stamp() {
    if (!ask2.hidden) { ask2.hidden = true; return; }
    const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const when = $("input", { type: "datetime-local", value: now, "aria-label": "Date and time" }), how = $("select", { "aria-label": "How it's shown" }, [["f", "Date and time"], ["F", "Weekday, date and time"], ["D", "Date"], ["d", "Short date"], ["t", "Time"], ["T", "Time with seconds"], ["s", "Short date and time"], ["S", "Short date, time with seconds"], ["R", "How long ago, or until"]].map(([v, l]) => $("option", { value: v }, l)));
    ask2.replaceChildren(when, how, $("button", { type: "button", class: "btn sm", on: { click: () => { const t = Math.floor(new Date(when.value) / 1000); if (!Number.isFinite(t)) return; ask2.hidden = true; put(`<t:${t}:${how.value}>`); } } }, "Put it in"));
    ask2.hidden = false; when.focus();
  }

  // ---------- redactions ----------
  const found = () => scan(ta.value).ranges;
  function redact(k, a, b) { // k: a level, "F", or null to take it off
    const v = ta.value;
    for (const r of found()) if (r.from < b && r.to > a) { a = Math.min(a, r.from); b = Math.max(b, r.to); }
    const words = v.slice(a, b).replace(/⟦[1-5F]\|/g, "").replace(/(^|[^\\])((?:\\\\)*)⟧/g, (m, x, y, i, all) => (/⟦[1-5F]$/.test(all.slice(0, i + 1)) ? m : x + y));
    if (/⟦[1-5F]⟧/.test(words)) return tell("That takes in something already redacted for good. Select the words on either side of it instead.");
    if (k === null) return put(words, a, b, 0, words.length);
    const lead = /^\s*/.exec(words)[0], tail = /\s*$/.exec(words)[0], mid = words.trim();
    if (!mid) return tell("Select the words to redact first.");
    tell("");
    put(`${lead}⟦${k}|${mid}⟧${tail}`, a, b, lead.length, lead.length + mid.length + 4);
  }
  let redOpen = false;
  function drawRed() {
    const [a, b] = sel(), r = found().find((x) => (a === b ? a > x.from && a < x.to : x.from < b && x.to > a));
    red.hidden = tapping || (!r && !redOpen);
    if (red.hidden) return;
    const now = lv(), higher = now === null ? [] : LEVEL.map((_, n) => n).filter((n) => n > now);
    const pick = (k, label) => $("button", { type: "button", class: `btn sm${r?.k === k ? " on" : ""}`, "aria-pressed": r ? String(r.k === k) : null, on: { mousedown: (e) => e.preventDefault(), click: () => { redOpen = false; r ? redact(k, r.from, r.to) : redact(k, ...sel()); } } }, label);
    red.replaceChildren($("b", {}, r ? (r.k === "F" ? "A full redaction. It's permanent once you save." : `Redacted below Level ${r.k}.`) : a === b ? "Select the words to redact, then pick who can still read them." : "Who can still read the selected words?"),
      $("div", { class: "row" }, higher.map((n) => pick(n, n === 5 ? "Level 5 only" : `Level ${n} and up`)), pick("F", "Full: no one, ever"),
        r ? $("button", { type: "button", class: "btn sm", on: { mousedown: (e) => e.preventDefault(), click: () => redact(null, r.from, r.to) } }, "Remove the redaction") : null,
        !r ? $("button", { type: "button", class: "btn sm", on: { click: () => { redOpen = false; drawRed(); } } }, "Cancel") : null),
      now === null ? $("p", { class: "note small" }, "Pick the document's own level first to redact by level.") : now === 5 ? $("p", { class: "note small" }, "Only the Council can open a Level 5 document, so only a full redaction would hide anything.") : "");
  }

  // On a phone: the text on a screen of its own. Tap a word, tap another to take in everything between, then pick a level.
  const phone = () => matchMedia("(pointer: coarse), (max-width: 600px)").matches;
  const PIECES = /(\\[⟦⟧])|⟦([1-5F])\||⟦([1-5F])⟧|(⟧)|(\]\([^)\n]*\)|<[^>\s]+>|https?:\/\/\S+)|([\p{L}\p{N}](?:[\p{L}\p{N}\p{M}'’@.:/-]*[\p{L}\p{N}\p{M}])?|_{3,})/gu;
  function tapRedact() {
    let from = null, to = null, held = null, past = [], words = [];
    const page = $("div", { class: "taptext" }), hint = $("p", { class: "taphint", role: "status" }), picks = $("div", { class: "row" });
    const undo = $("button", { type: "button", class: "btn sm", on: { click: () => { if (!past.length) return; ta.value = past.pop(); changed(); clear(); fill(); } } }, "Undo");
    const box = $("dialog", { class: "tapbox", "aria-label": "Redact" },
      $("div", { class: "taphead row" }, $("b", {}, "Redact"), undo, $("button", { type: "button", class: "btn sm main", on: { click: () => shut() } }, "Done")), page, $("div", { class: "tapfoot" }, hint, picks));
    const shut = () => { removeEventListener("hashchange", shut); tapping = false; box.remove(); document.documentElement.classList.remove("tapping"); };
    const clear = () => { from = to = held = null; };
    const set = (k) => {
      const [a, b] = held ? [held.from, held.to] : [from, to], was = ta.value;
      tell(""); redact(k, a, b);
      if (ta.value !== was) { past.push(was); clear(); fill(); } else { foot(); hint.textContent = status.textContent || hint.textContent; }
    };
    function foot() {
      const now = lv(), any = held || from !== null, pick = (k, label) => $("button", { type: "button", class: `btn sm${held?.k === k ? " on" : ""}`, on: { click: () => set(k) } }, label);
      undo.disabled = !past.length;
      for (const w of words) w.el.classList.toggle("on", held ? w.a >= held.from && w.b <= held.to : from !== null && w.a >= from && w.b <= to);
      if (now === null) {
        const s = level.cloneNode(true); s.removeAttribute("name"); s.value = ""; s.setAttribute("aria-label", "Classification level"); s.onchange = () => { level.value = s.value; level.dispatchEvent(new Event("change")); foot(); };
        hint.textContent = "First, what level is the document itself?"; return picks.replaceChildren(s);
      }
      hint.textContent = held ? (held.k === "F" ? "Full redaction. It's permanent once you save." : `Redacted below Level ${held.k}. Change it?`) : any ? "Tap another word to reach further, or pick who can still read it." : "Tap the first word to hide.";
      picks.replaceChildren(...(any ? [...LEVEL.map((_, n) => n).filter((n) => n > now).map((n) => pick(n, n === 5 ? "Level 5" : `Level ${n}+`)), pick("F", "Full"), held ? pick(null, "Remove") : $("button", { type: "button", class: "btn sm", on: { click: () => { clear(); foot(); } } }, "Clear")] : []));
    }
    function fill() {
      const v = ta.value, { ranges, errors } = scan(v), out = []; let i = 0, k = null;
      words = [];
      if (errors.length) { page.replaceChildren($("p", { class: "msg bad" }, `Line ${errors[0].line}: ${errors[0].message}`)); hint.textContent = "Fix that line in the text first."; return picks.replaceChildren(); }
      const plain = (t) => { if (t) out.push(k ? $("span", { class: `tapin l${k === "F" ? "f" : k}` }, t) : t); };
      for (const m of v.matchAll(PIECES)) {
        plain(v.slice(i, m.index)); i = m.index + m[0].length;
        if (m[2]) k = m[2]; else if (m[4]) k = null;
        else if (m[3]) out.push($("span", { class: m[3] === "F" ? "bar full" : `bar l${m[3]}` }, m[3] === "F" ? "" : `Level ${m[3]}`));
        else if (m[6]) { const el = $("span", { class: k ? `tapw tapin l${k === "F" ? "f" : k}` : "tapw" }, m[0]), w = { a: m.index, b: i, el, r: ranges.find((r) => r.from <= m.index && r.to >= i) }; el.word = w; words.push(w); out.push(el); }
        else plain(m[0]);
      }
      plain(v.slice(i)); page.replaceChildren(...out); foot();
      if (!words.length) hint.textContent = "There's no text to redact yet.";
    }
    page.onclick = (e) => {
      const w = e.target.closest(".tapw")?.word;
      if (!w) return;
      if (w.r) { clear(); held = w.r; } else if (held || from === null) { held = null; from = w.a; to = w.b; }
      else if (w.a >= from && w.b <= to) { if (words.filter((x) => x.a >= from && x.b <= to).length === 1) clear(); else { from = w.a; to = w.b; } } // inside: start again there
      else { from = Math.min(from, w.a); to = Math.max(to, w.b); }
      foot();
    };
    const [a, b] = sel(); tapping = true; redOpen = false; red.hidden = true;
    box.addEventListener("close", shut); addEventListener("hashchange", shut);
    fill();
    const mine = words.filter((w) => !w.r && w.a < b && w.b > a); if (a !== b && mine.length) { from = mine[0].a; to = mine.at(-1).b; foot(); }
    ta.blur(); document.body.append(box); document.documentElement.classList.add("tapping"); box.showModal();
    (words.find((w) => w.b > a) ?? words[0])?.el.scrollIntoView({ block: "center" });
  }

  // ---------- files ----------
  const placed = () => new Set(pictures(ta.value).map((p) => p.file));
  function drawFiles() {
    const here = placed(), now = lv() ?? 0;
    for (const f of files) if (f.level < now) f.level = now;
    fileBox.replaceChildren(...files.map((f) => {
      const gone = f.inline && f.id && !here.has(f.id);
      const at = $("select", { "aria-label": `Who can open ${f.name}` }, LEVEL.map((_, n) => n).filter((n) => n >= now).map((n) => $("option", { value: String(n) }, n === now ? `Level ${n}, like the document` : n === 5 ? "Level 5 only" : `Level ${n} and up`)));
      at.value = String(f.level); at.onchange = () => { f.level = Number(at.value); dirty = true; later(); };
      const off = $("button", { type: "button", class: "btn sm", "aria-label": `Remove ${f.name}`, on: { click: () => remove(f) } }, "Remove");
      return $("div", { class: `upfile${f.error ? " bad" : ""}` }, $("span", { class: "kind" }, f.type || "…"), $("div", { class: "filename" }, $("b", {}, f.name), $("span", { class: "note small" }, f.error ? f.error : f.id ? `${sizeOf(f.size)} · ${gone ? "not in the text any more, so it won't be saved" : f.inline ? "in the text" : "attached"}` : f.step ?? "Waiting"),
        f.id || f.error ? null : (f.bar = $("progress", { max: "1", value: String(f.at ?? 0), "aria-label": `Sending ${f.name}` })), (f.notes ?? []).map((n) => $("span", { class: "small warnline" }, NOTES[n] ?? ""))), f.error ? null : at,
        gone ? $("button", { type: "button", class: "btn sm", on: { click: () => place(f) } }, "Put it back") : null, off);
    }));
  }
  const place = (f) => block(`![](file:${f.id})`, 2)();
  function remove(f) {
    files = files.filter((x) => x !== f); f.off = true; dirty = true;
    if (f.inline && f.id) { const m = new RegExp(`^!\\[[^\\]\\n]*\\]\\(file:${f.id}\\)[ \\t]*\\n?`, "m").exec(ta.value); if (m) put("", m.index, m.index + m[0].length); }
    drawFiles(); later();
  }
  async function add(file, inline) {
    if (files.length >= FILES_MAX) return tell(`A document can have at most ${FILES_MAX} files and pictures.`);
    const f = { name: file.name || "picture.png", type: (/\.(\w+)$/.exec(file.name)?.[1] ?? "").toLowerCase(), size: file.size, level: lv() ?? 0, inline };
    files.push(f); dirty = true; busy++; drawFiles();
    const step = (t, at) => { f.step = t; f.at = at; if (f.bar?.isConnected) { f.bar.value = at; f.bar.previousSibling.textContent = t; } };
    try {
      if (file.size > FILE_MAX) throw new Error(`That's ${sizeOf(file.size)}. The most is 10 MB.`);
      if (!file.size) throw new Error("That file is empty.");
      const bytes = new Uint8Array(await file.arrayBuffer()), parts = Math.ceil(bytes.length / PIECE), batch = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      let r;
      for (let part = 0; part < parts && !f.off; part++) {
        const at = (p) => (part + p) / parts;
        r = await ask("council.doc.file", { batch, part, parts, name: f.name.slice(-120) }, bytes.subarray(part * PIECE, (part + 1) * PIECE), { big: true, progress: (p) => step(p < 1 ? `Sending ${Math.round(at(p) * 100)}%` : part + 1 < parts ? `Sending ${Math.round(at(1) * 100)}%` : "Core Systems is checking it", at(p)) });
      }
      if (f.off) return;
      Object.assign(f, r.kept, { notes: r.notes });
      if (f.inline && !isPicture(f.type)) f.inline = false;
      // Core Systems cleans it, so what's shown here is what it kept, not what was picked
      if (f.size === bytes.length) local.set(f.id, bytes); else f.cleaned = true;
      if (isPicture(f.type)) local.set(f.id, bytes);
      if (f.inline) place(f);
    } catch (e) { f.error = e.message || "It didn't go through."; } finally { busy--; if (view.isConnected) { drawFiles(); later(); } }
  }
  const chooser = (accept, multiple, run) => { const i = $("input", { type: "file", accept, multiple, class: "sr", tabindex: "-1", "aria-hidden": "true" }); i.onchange = () => { const l = [...i.files]; i.value = ""; l.forEach(run); }; return i; };
  const pickPic = chooser(".png,.jpg,.jpeg,.webp", true, (f) => add(f, true)), pickFile = chooser(ACCEPT, true, (f) => add(f, false));
  const also = $("input", { type: "checkbox" });
  const pickLoad = chooser(".docx,.pdf,.txt,.md", false, async (file) => {
    importNote.hidden = false; importNote.textContent = `Reading ${file.name}`;
    try {
      const r = await (await import("./docimport.js?v=1")).fromFile(file);
      if (r.text) { const has = ta.value.trim(); if (has) { ta.setSelectionRange(ta.value.length, ta.value.length); put(`\n\n${r.text}`); } else put(r.text, 0, ta.value.length, 0); if (!title.value.trim()) title.value = file.name.replace(/\.\w+$/, "").slice(0, 100); ta.scrollTop = 0; }
      importNote.textContent = [r.text ? `Loaded from ${file.name}. Read it through before you save.` : "", ...r.notes].filter(Boolean).join(" ");
      if (also.checked || !r.text) add(file, false);
    } catch (e) { importNote.textContent = e.shown ? e.message : "That file couldn't be read."; }
  });
  ta.addEventListener("paste", (e) => { const p = [...(e.clipboardData?.files ?? [])]; if (p.length && !e.clipboardData.getData("text/plain")) { e.preventDefault(); p.forEach((f) => add(f, /^image\//.test(f.type))); } });

  // ---------- preview ----------
  const asLevel = $("select", { "aria-label": "View as" }, [5, 4, 3, 2, 1, 0].map((n) => $("option", { value: String(n) }, `Level ${n}${n === 0 ? " or signed out" : ""}`)));
  const sheet = $("div");
  const opener = async (f) => local.get(f.id) ?? open(f);
  function drawLook() {
    if (look.hidden) return;
    const me = Number(asLevel.value), at = lv() ?? 0;
    const { errors } = scan(ta.value);
    if (errors.length) return sheet.replaceChildren($("p", { class: "msg bad" }, `Line ${errors[0].line}: ${errors[0].message}`));
    if (me < at) return sheet.replaceChildren($("article", { class: "paper shut" }, $("p", { class: "stamp" }, "Sealed"), $("p", {}, `This document needs Clearance Level ${at}. You hold Level ${me}.`)));
    const mine = readerCopy({ text: dropFull(ta.value), level: at, files: files.filter((f) => f.id) }, me);
    sheet.replaceChildren(paper({ ...mine, fmt: 1, level: at, title: title.value.trim() || "Untitled", kicker: number ?? "RD-DOC-___", line: "Preview: nothing is saved yet" }, opener));
  }
  asLevel.onchange = drawLook;
  const lookBtn = $("button", { class: "btn", type: "button", "aria-expanded": "false", on: { click: () => { look.hidden = !look.hidden; lookBtn.setAttribute("aria-expanded", String(!look.hidden)); lookBtn.textContent = look.hidden ? "Preview" : "Hide preview"; drawLook(); if (!look.hidden) look.scrollIntoView({ block: "start", behavior: "smooth" }); } } }, "Preview");
  look.append($("div", { class: "row lookbar" }, $("h3", {}, "Preview"), $("label", {}, "View as ", asLevel)), sheet);

  // ---------- keeping up with the typing ----------
  function check() {
    const n = ta.value.length, { errors } = scan(ta.value);
    count.textContent = `${n.toLocaleString()} / ${TEXT_MAX.toLocaleString()}`; count.classList.toggle("over", n > TEXT_MAX);
    trouble.hidden = !errors.length && n <= TEXT_MAX;
    trouble.textContent = errors.length ? `Line ${errors[0].line}, character ${errors[0].col}: ${errors[0].message}` : n > TEXT_MAX ? `That's ${(n - TEXT_MAX).toLocaleString()} characters over the limit, so it can't be saved yet.` : "";
    return errors;
  }
  const later = () => { const t = ++token; setTimeout(() => { if (t === token && view.isConnected) { check(); drawLook(); } }, 300); };
  function changed() { dirty = true; review2.hidden = true; if (files.some((f) => f.inline)) drawFiles(); drawRed(); later(); }
  ta.addEventListener("input", changed); title.addEventListener("input", () => { dirty = true; later(); });
  for (const e of ["keyup", "mouseup", "select", "focus"]) ta.addEventListener(e, drawRed);
  level.addEventListener("change", () => { dirty = true; review2.hidden = true; drawFiles(); drawRed(); later(); });
  ta.addEventListener("keydown", (e) => { if (!(e.ctrlKey || e.metaKey) || e.altKey) return; const k = { b: wrap("**"), i: wrap("*"), u: wrap("__") }[e.key.toLowerCase()]; if (k && !e.shiftKey) { e.preventDefault(); k(); } });
  const leaving = (e) => { if (!view.isConnected) return removeEventListener("beforeunload", leaving); if (dirty) { e.preventDefault(); e.returnValue = ""; } };
  addEventListener("beforeunload", leaving);

  // ---------- saving ----------
  async function save() {
    saving = true; send.disabled = true; review2.hidden = true; tell("Filing it.", true);
    try {
      // the words of a full redaction stop here: they aren't even sent
      const text = dropFull(ta.value), here = new Set(pictures(text).map((p) => p.file));
      const req = { ...(id == null ? {} : { id }), title: title.value, level: lv(), fmt: 1, files: files.filter((f) => f.id && (!f.inline || here.has(f.id))).map((f) => ({ id: f.id, level: f.level, inline: Boolean(f.inline) })) };
      const r = (await fits({ op: "council.doc.save", ...req, text })) ? await ask("council.doc.save", { ...req, text }) : await ask("council.doc.save", { ...req, packed: true }, new TextEncoder().encode(text), { big: true });
      dirty = false; removeEventListener("beforeunload", leaving);
      done(r.id);
    } catch (e) { tell(e.message); send.disabled = false; }
    saving = false;
  }
  const goTo = (at) => { ta.focus(); ta.setSelectionRange(at, at + 1); const n = ta.value.slice(0, at).split("\n").length; ta.scrollTop = Math.max(0, (n - 4) * parseFloat(getComputedStyle(ta).lineHeight)); };
  function onSubmit(e) {
    e.preventDefault();
    if (saving) return;
    tell("");
    if (!title.value.trim()) { title.focus(); return tell("Give it a title."); }
    if (lv() === null) { level.focus(); return tell("Pick a classification level."); }
    const errors = check();
    if (errors.length) { goTo(errors[0].at); return tell(`Nothing was saved. Line ${errors[0].line}: ${errors[0].message}`); }
    if (ta.value.length > TEXT_MAX) return tell(trouble.textContent);
    if (busy) return tell("A file is still being sent. Wait for it, or remove it.");
    if (files.some((f) => f.error)) return tell("One of the files didn't go through. Remove it, then save.");
    const keeps = files.filter((f) => f.id);
    if (!ta.value.trim() && !keeps.some((f) => !f.inline)) return tell("Write something in it, or attach a file.");
    const r = review(ta.value, lv()), list = [], under = pictures(ta.value).filter((p) => p.k === "F").length;
    const mine = new Set(files.map((f) => f.id)); if (pictures(ta.value).some((p) => !mine.has(p.file))) return tell("There's a picture in the text that isn't here any more. Take its line out, or add it again.");
    if (r.full) list.push($("li", {}, $("b", {}, `${many(r.full, "full redaction")} will be permanent.`), ` The words${under ? " and pictures" : ""} under ${r.full === 1 ? "it" : "them"} are erased when you save. No one can get them back: not the Council, not Core Systems.`, doc.fmt !== undefined && id != null ? " Copies of the database made before now could still hold them." : ""));
    for (const x of r.idle) list.push($("li", {}, $("b", {}, `The Level ${x.k} redaction on line ${x.line} hides nothing.`), ` Everyone who can open a Level ${lv()} document can read it. `, $("button", { type: "button", class: "btn sm", on: { click: () => { review2.hidden = true; goTo(x.at + 3); drawRed(); } } }, "Go to it")));
    const attached = keeps.filter((f) => !f.inline);
    if (r.redactions && attached.length) list.push($("li", {}, $("b", {}, `The attached ${attached.length === 1 ? "file" : "files"} could still contain the redacted words.`), " Redactions only change the text here, not the files. Check them, raise their level, or remove them:", attached.map((f) => {
      const s = $("select", { "aria-label": `Who can open ${f.name}` }, LEVEL.map((_, n) => n).filter((n) => n >= lv()).map((n) => $("option", { value: String(n) }, `Level ${n}${n === 5 ? " only" : " and up"}`))); s.value = String(f.level);
      const row = $("div", { class: "row" }, $("span", {}, f.name), s, $("button", { type: "button", class: "btn sm", on: { click: () => { remove(f); review2.hidden = false; row.remove(); } } }, "Remove")); s.onchange = () => { f.level = Number(s.value); drawFiles(); later(); }; return row;
    })));
    if (!list.length) return save();
    const sure = r.full ? $("input", { type: "checkbox" }) : null;
    const go = $("button", { type: "button", class: "btn main", disabled: Boolean(r.full), on: { click: save } }, r.full ? "Erase the words and save" : "Save it like this");
    if (sure) sure.onchange = () => { go.disabled = !sure.checked; };
    review2.replaceChildren($("h3", {}, "Before you save"), $("ul", {}, list), sure ? $("label", { class: "tick" }, sure, " I understand this can't be undone") : "", $("div", { class: "row" }, go, $("button", { type: "button", class: "btn", on: { click: () => { review2.hidden = true; ta.focus(); } } }, "Go back")));
    review2.hidden = false; review2.focus(); review2.scrollIntoView({ block: "nearest" });
  }

  // ---------- put together ----------
  const group = (name, ...b) => $("div", { class: "tools", role: "group", "aria-label": name }, b);
  const mark = (c, t) => $("span", { class: c }, t);
  const bar = $("div", { class: "toolbar" },
    group("Letters", btn(mark("t-b", "B"), "Bold", wrap("**")), btn(mark("t-i", "I"), "Italic", wrap("*")), btn(mark("t-u", "U"), "Underline", wrap("__")), btn(mark("t-s", "S"), "Strikethrough", wrap("~~")), btn("`x`", "Code", wrap("`", "`", "code"))),
    group("Lines", btn("H1", "Big heading", before("# ")), btn("H2", "Heading", before("## ")), btn("H3", "Small heading", before("### ")), btn("-#", "Small text", before("-# ")), btn("❝", "Quote", before("> ")), btn("•", "Bulleted list", before("- ")), btn("1.", "Numbered list", before((i) => `${i + 1}. `))),
    group("Things", btn("{ }", "Code block", codeBlock), btn("Link", "Link", link), btn("Time", "Date and time, in each reader's own time zone", stamp)),
    group("Extras Discord doesn't have", btn("Centre", "Centred line", lines((l) => (/^->.*<-$/.test(l) ? l.slice(2, -2) : l.trim() ? `->${l.trim()}<-` : l))), btn("Divider", "Dividing line", block(":---:")), btn("Table", "Table", table), btn("☐", "Checkbox", before("[ ] ")), btn("Sign here", "Two signature lines, side by side", signature)),
    group("Hiding", btn("▇ Redact", "Redact the selected words", () => { if (phone()) return tapRedact(); redOpen = true; const [a, b] = sel(); ta.focus(); ta.setSelectionRange(a, b); drawRed(); }, "redtool"), btn("Spoiler", "Spoiler", wrap("||")), mark("note small", "Spoilers hide nothing for real: anyone can open them. Redact what has to stay secret.")),
    group("Files", btn("Picture", "Put a picture in the text", () => pickPic.click()), btn("Attach a file", "Attach a file", () => pickFile.click()), btn("Load from file", "Turn a DOCX, PDF, TXT or MD into text here", () => pickLoad.click()), $("label", { class: "tick small" }, also, " and attach the original")), pickPic, pickFile, pickLoad);
  const form = $("form", { class: "panel docedit", novalidate: true }, $("h2", {}, id == null ? "File a document" : `Edit ${number}`),
    doc.fmt === 0 ? $("p", { class: "note small" }, "This one was filed as plain text. Saving it here turns formatting on, so check the preview first.") : null,
    $("label", { class: "f" }, $("span", {}, "Title"), title), $("label", { class: "f" }, $("span", {}, "Classification level"), level),
    bar, ask2, importNote, $("label", { class: "f" }, $("span", {}, "Text", count), ta), red, trouble, fileBox,
    $("p", { class: "note small" }, 'Anyone below the level sees only "Sealed document" and the level. They don\'t get the title or the files. PDF, DOCX, TXT, MD, PNG, JPG or WEBP, 10 MB each, 10 at most. Author, dates and location are taken out of every file.'),
    review2, $("div", { class: "row" }, send, lookBtn), status);
  form.onsubmit = onSubmit;
  view.replaceChildren($("p", { class: "small" }, $("a", { href: id == null ? "#documents" : `#documents/${id}` }, "← Back")), form, look);
  drawFiles(); check();
}
