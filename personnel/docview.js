// Draws a document: what docfmt.js read out of its text, as elements. Every word goes in as a text node, never as HTML.
// A reader's copy comes from Core Systems with its redacted words already gone, so a bar here has nothing behind it.
import { scan, parse } from "./docfmt.js?v=1";

export function h(tag, set = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(set)) if (v !== undefined && v !== null && v !== false) k === "on" ? Object.entries(v).forEach(([e, f]) => el.addEventListener(e, f)) : el.setAttribute(k, v === true ? "" : v);
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined));
  return el;
}
const NEVER = "Not even Level 5 clearance will open this.";

// ---------- bars ----------
// One note for the whole page, placed by the bar it's about, so nothing that scrolls can cut it off.
let tip = null;
function showTip(el) {
  hideTip();
  tip = h("div", { class: "bartip", role: "tooltip", id: "bartip" }, el.dataset.tip);
  tip.for = el;
  el.setAttribute("aria-describedby", "bartip");
  document.body.append(tip);
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, t = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${r.top - t - 8 > 4 ? r.top - t - 8 : r.bottom + 8}px`;
}
function hideTip() { tip?.for.removeAttribute("aria-describedby"); tip?.remove(); tip = null; }
addEventListener("scroll", hideTip, { passive: true, capture: true });
addEventListener("hashchange", hideTip);
addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
function bar(k) {
  const full = k === "F", say = full ? NEVER : `Redacted. Needs Clearance Level ${k}.`;
  const el = h("span", { class: full ? "bar full" : `bar l${k}`, tabindex: "0", role: "img", "aria-label": full ? `Redacted. ${NEVER}` : say, "data-tip": say }, full ? "" : `Level ${k}`);
  for (const e of ["mouseenter", "focus", "click"]) el.addEventListener(e, () => showTip(el));
  for (const e of ["mouseleave", "blur"]) el.addEventListener(e, hideTip);
  return el;
}

// ---------- times ----------
const DATE = { t: { timeStyle: "short" }, T: { timeStyle: "medium" }, d: { dateStyle: "short" }, D: { dateStyle: "long" }, f: { dateStyle: "long", timeStyle: "short" }, F: { dateStyle: "full", timeStyle: "short" }, s: { dateStyle: "short", timeStyle: "short" }, S: { dateStyle: "short", timeStyle: "medium" } };
function ago(ms) {
  const s = (ms - Date.now()) / 1000, a = Math.abs(s), f = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [u, n, upto] of [["second", 1, 45], ["minute", 60, 2700], ["hour", 3600, 79200], ["day", 86400, 2246400], ["month", 2629800, 28927800]]) if (a < upto) return f.format(Math.round(s / n), u);
  return f.format(Math.round(s / 31557600), "year");
}
function time(n) {
  const d = new Date(n.at * 1000);
  return h("time", { datetime: d.toISOString(), title: d.toLocaleString(undefined, DATE.F), class: "ts" }, n.style === "R" ? ago(+d) : d.toLocaleString(undefined, DATE[n.style]));
}

// ---------- colours in code ----------
// Discord's ansi blocks: 30-37 for the letters, 40-47 behind them, 1 bold, 4 underlined.
function ansi(v) {
  const out = []; let cls = new Set(), i = 0;
  for (const m of v.matchAll(/\u001b\[([\d;]*)m/g)) {
    if (m.index > i) out.push([i, m.index, [...cls].join(" ")]);
    out.push([m.index, m.index + m[0].length, null]); // not shown
    i = m.index + m[0].length;
    for (const n of (m[1] || "0").split(";").map(Number)) {
      const drop = (p) => { cls = new Set([...cls].filter((c) => !c.startsWith(p))); };
      if (n === 0) cls = new Set(); else if (n === 1) cls.add("a-b"); else if (n === 4) cls.add("a-u"); else if (n >= 30 && n <= 37) { drop("a-f"); cls.add(`a-f${n - 30}`); } else if (n >= 40 && n <= 47) { drop("a-g"); cls.add(`a-g${n - 40}`); }
    }
  }
  out.push([i, v.length, [...cls].join(" ")]);
  return out;
}
async function colours(v, lang) {
  const { default: hljs } = await import("./vendor/highlight/highlight.min.js");
  if (!hljs.getLanguage(lang)) return null;
  // its answer is HTML: read in a document of its own, where nothing can run, and only the letters and class names are used
  const doc = new DOMParser().parseFromString(hljs.highlight(v, { language: lang }).value, "text/html"), out = [];
  let i = 0;
  (function walk(el, cls) { for (const n of el.childNodes) if (n.nodeType === 3) { out.push([i, i + n.data.length, cls]); i += n.data.length; } else walk(n, [cls, n.className].filter(Boolean).join(" ")); })(doc.body, "");
  return i === v.length ? out : null;
}

// ---------- the text ----------
// picture: async (file id) -> an address to show it from. names: (file id) -> its name
export function draw(source, { picture, names = () => "" } = {}) {
  const { clean, ranges, errors } = scan(source);
  if (errors.length) return h("p", { class: "note" }, "This document's redactions are damaged, so it can't be shown.");
  const inRange = (p) => ranges.find((r) => p >= r.s && p < r.e);
  const marked = (r, ...kids) => h("span", { "data-r": r.s, class: `rx l${r.k === "F" ? "f" : r.k}`, title: r.k === "F" ? "Fully redacted once it's saved" : `Redacted below Level ${r.k}`, "data-l": r.k === "F" ? "Full" : `L${r.k}` }, ...kids);
  // letters that came from p onwards, with the redactions you can read laid over them
  function letters(v, p, cls = "") {
    const out = [];
    for (let i = 0; i < v.length;) {
      const r = inRange(p + i);
      let j = i + 1;
      if (r) j = Math.min(v.length, r.e - p); else while (j < v.length && !inRange(p + j)) j++;
      const t = cls ? h("span", { class: cls }, v.slice(i, j)) : document.createTextNode(v.slice(i, j));
      out.push(r ? marked(r, t) : t);
      i = j;
    }
    return out;
  }
  const TAG = { b: "strong", i: "em", u: "u", s: "s" };
  const over = (n, el) => { const r = ranges.find((x) => x.s < n.p + (n.len ?? 1) && x.e > n.p); return r ? marked(r, el) : el; };
  const inline = (ns) => ns.flatMap((n) => {
    if (n.t === "x") return letters(n.v, n.p);
    if (n.t === "bar") return bar(n.k);
    if (n.t === "atom") return over(n, h("span", { class: "mention" }, n.v));
    if (n.t === "time") return over(n, time(n));
    if (n.t === "code1") return h("code", {}, inline(n.kids));
    if (n.t === "a") return h("a", { href: n.href, target: "_blank", rel: "noopener noreferrer nofollow", title: n.href }, inline(n.kids));
    if (n.t === "spoiler") {
      const inner = h("span", {}, inline(n.kids)); inner.inert = true;
      const el = h("span", { class: "spoiler", role: "button", tabindex: "0", "aria-label": "Spoiler. Press to show it.", "aria-expanded": "false" }, inner);
      const open = (e) => { if (!inner.inert || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return; e.preventDefault(); e.stopPropagation(); inner.inert = false; el.classList.add("open"); for (const a of ["role", "aria-label", "aria-expanded"]) el.removeAttribute(a); };
      el.addEventListener("click", open); el.addEventListener("keydown", open);
      return el;
    }
    return h(TAG[n.t], {}, inline(n.kids));
  });
  function code(b) {
    const el = h("code", {});
    const put = (bits) => el.replaceChildren(...bits.flatMap(([a, z, cls]) => {
      if (cls === null) return [];
      const out = [];
      for (let i = a; i < z;) {
        if (b.v[i] >= "\ue0f1" && b.v[i] <= "\ue0f6") { const k = b.v.charCodeAt(i) - 0xe0f0; out.push(bar(k === 6 ? "F" : k)); i++; continue; }
        let j = i + 1;
        while (j < z && b.at[j] === b.at[j - 1] + 1 && !(b.v[j] >= "\ue0f1" && b.v[j] <= "\ue0f6")) j++;
        out.push(...letters(b.v.slice(i, j).replace(/\u001b/g, ""), b.at[i], cls)); i = j;
      }
      return out;
    }));
    put(b.lang === "ansi" ? ansi(b.v) : [[0, b.v.length, ""]]);
    if (b.lang && b.lang !== "ansi") colours(b.v, b.lang).then((c) => { if (c) { put(c); tags(el); } }).catch(() => {});
    return h("pre", { tabindex: "0", "aria-label": "Code" }, el);
  }
  function list(items) { // flat, by how far in each one is -> nested
    const root = { ind: -1, el: null, box: document.createDocumentFragment() }, stack = [root];
    for (const it of items) {
      while (stack.length > 1 && (it.ind < stack.at(-1).ind || (it.ind === stack.at(-1).ind && it.ord !== stack.at(-1).ord))) stack.pop();
      let top = stack.at(-1);
      if (top === root || it.ind > top.ind) {
        const el = h(it.ord ? "ol" : "ul", it.ord && it.num !== 1 ? { start: it.num } : {});
        (top === root ? root.box : top.el.lastElementChild ?? top.el).append(el);
        stack.push((top = { ind: it.ind, ord: it.ord, el }));
      }
      top.el.append(h("li", {}, inline(it.kids)));
    }
    return root.box;
  }
  const cap = (b) => (b.kids.length ? h("figcaption", {}, inline(b.kids)) : null);
  const plain = (b) => b.kids.map(function t(n) { return n.t === "x" || n.t === "atom" ? n.v : n.t === "bar" ? "" : (n.kids ?? []).map(t).join(""); }).join("");
  const blocks = (bs) => bs.map((b) => {
    const mid = b.center ? { class: "mid" } : {};
    switch (b.t) {
      case "p": return h("p", mid, inline(b.kids));
      case "h": return h(`h${b.n + 2}`, { class: `dh${b.n}${b.center ? " mid" : ""}` }, inline(b.kids));
      case "sub": return h("p", { class: `tiny${b.center ? " mid" : ""}` }, inline(b.kids));
      case "quote": return h("blockquote", {}, blocks(b.kids));
      case "list": return list(b.items);
      case "check": return h("p", { class: "check", style: b.ind ? `margin-left:${Math.min(b.ind, 12) * 0.6}em` : null }, h("span", { class: b.on ? "box on" : "box", role: "img", "aria-label": b.on ? "Checked" : "Not checked" }), h("span", {}, inline(b.kids)));
      case "code": return code(b);
      case "hr": return h("hr");
      case "sig": return h("div", { class: "sig" }, [0, 1].map((c) => h("div", {}, b.rows.map((r) => h("p", {}, inline(r[c]))))));
      case "table": return h("div", { class: "scroll", tabindex: "0", role: "group", "aria-label": "Table" }, h("table", {}, h("thead", {}, h("tr", {}, b.head.map((c, i) => h("th", { class: b.align[i] || null }, inline(c))))), h("tbody", {}, b.rows.map((r) => h("tr", {}, b.head.map((_, i) => h("td", { class: b.align[i] || null }, inline(r[i] ?? []))))))));
      case "img": {
        if (b.sealed !== null) return sealedFile(b.sealed);
        const box = h("div", { class: "pic wait" }, "Opening the picture"), fig = h("figure", {}, box, cap(b));
        whenNear(box, async () => {
          try { const img = new Image(); img.alt = plain(b) || names(b.file) || "Picture"; img.src = await picture(b.file); await img.decode(); box.replaceWith(img); } catch (e) { box.textContent = e.status ? e.message : "The picture couldn't be shown."; box.classList.remove("wait"); }
        });
        const r = inRange(parseAt(b.file));
        return r ? h("div", { class: `rxbox l${r.k === "F" ? "f" : r.k}`, title: r.k === "F" ? "Fully redacted once it's saved" : `Redacted below Level ${r.k}`, "data-l": r.k === "F" ? "Full" : `L${r.k}` }, fig) : fig;
      }
    }
    return "";
  });
  const st = parse(clean), parseAt = (file) => st.leaves.find((l) => l.type === "img" && l.file === file)?.s ?? -1;
  const all = h("div", { class: "rich" }, blocks(st.blocks));
  tags(all);
  return all;
}
// A redaction's little level goes once at its end in each line, not after every piece of it.
function tags(root) {
  const last = new Map();
  for (const el of root.querySelectorAll(".rx")) { const box = el.closest("p, li, td, th, pre, h3, h4, h5, figcaption") ?? root, k = `${el.dataset.r}`; if (!last.has(box)) last.set(box, new Map()); last.get(box).set(k, el); el.classList.remove("end"); }
  for (const m of last.values()) for (const el of m.values()) el.classList.add("end");
}
export const sealedFile = (level) => h("div", { class: "sealfile" }, h("b", {}, "Sealed attachment"), h("span", { class: `tier t${level}` }, `Level ${level}`));

// Runs once el is on screen, or nearly.
export function whenNear(el, run) {
  const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); run(); } }, { rootMargin: "400px" });
  o.observe(el);
}
