// What a document's text means: Discord's markdown, the extras it doesn't have, and redactions.
// The same file runs in two places: the page (preview, and drawing a document) and Core Systems (lib/personnel/docfmt.mjs, a
// copy; a test compares them), which takes out what a reader may not see BEFORE anything is sent. Nothing here touches the
// page, and nothing is ever turned into HTML: parse() gives plain data, docview.js draws it with text nodes.
//
// Redactions   ⟦4|words⟧   Level 4 and up read the words      ⟦4⟧  what everyone else is sent: a bar, nothing else
//              ⟦F|words⟧   Full, not saved yet                 ⟦F⟧  Full, saved: the words are gone
//              \⟦ and \⟧   the brackets themselves
// Extras       ->centred<-   :---: divider   | a | b | with |---|---| under it: table   [ ] and [x] checkboxes
//              :: left :: right ::  signature lines   ![caption](file:id) on its own line: a picture
//
// How a redaction is cut: the markers are taken off first and remembered as ranges over the clean text, so formatting,
// lists, tables and code are read as if they weren't there. cut() then replaces each hidden range with a bar, keeping only
// the marks (never words) that the text around it still needs.

export const LEVELS = [1, 2, 3, 4, 5];
const BAR = 0xe0f0; // private characters standing in for bars while the text is worked on: E0F1-E0F5 by level, E0F6 full
const PRIVATE = /[\ue0f0-\ue0ff]/g;
const barOf = (k) => String.fromCharCode(BAR + (k === "F" ? 6 : Number(k)));
const kindOf = (ch) => { const n = ch.charCodeAt(0) - BAR; return n === 6 ? "F" : n; };
const isBar = (ch) => ch >= "\ue0f1" && ch <= "\ue0f6";
const word = (ch) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
const space = (ch) => ch === undefined || /\s/.test(ch);

// ---------- redaction markers ----------
function place(src, at) {
  const before = src.slice(0, at), line = before.split("\n").length;
  return { at, line, col: at - before.lastIndexOf("\n") };
}
// -> { clean, ranges: [{ s, e, k, from, to }], errors: [{ at, line, col, message }] }   s, e in clean; from, to in the source.
// An error says where, never what: its words could be the hidden ones.
export function scan(source) {
  const src = String(source ?? "").replace(PRIVATE, "");
  const ranges = [], errors = [];
  let clean = "", open = null, slashes = 0;
  const bad = (at, message) => errors.push({ ...place(src, at), message });
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "⟦" || c === "⟧") {
      if (slashes % 2) { clean = clean.slice(0, -1) + c; slashes = 0; continue; }
      slashes = 0;
      if (c === "⟧") {
        if (!open) { bad(i, "This ⟧ closes a redaction that was never opened."); clean += c; continue; }
        if (!clean.slice(open.s).trim()) bad(open.from, "This redaction has nothing in it.");
        else ranges.push({ s: open.s, e: clean.length, k: open.k, from: open.from, to: i + 1 });
        open = null;
        continue;
      }
      const m = /^⟦([1-5F])([|⟧])/.exec(src.slice(i, i + 3));
      if (!m) { bad(i, "This ⟦ isn't a whole redaction: it needs a level or F after it."); clean += c; continue; }
      const k = m[1] === "F" ? "F" : Number(m[1]);
      if (open) { bad(i, `There's a redaction inside the one that starts on line ${place(src, open.from).line}.`); if (m[2] === "⟧") i += 2; continue; }
      if (m[2] === "⟧") { clean += barOf(k); i += 2; continue; }
      open = { s: clean.length, k, from: i };
      i += 2;
      continue;
    }
    slashes = c === "\\" ? slashes + 1 : 0;
    clean += c;
  }
  if (open) bad(open.from, "This redaction is never closed: its ⟧ is missing.");
  return { clean, ranges, errors };
}
// Back to source: edits are [from, to, text] over clean, in no order, not overlapping.
function rebuild(clean, ranges, edits) {
  const list = [...edits].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const put = (t) => [...t].map((c) => (isBar(c) ? `⟦${kindOf(c)}⟧` : c === "⟦" || c === "⟧" ? `\\${c}` : c)).join("");
  // what is left of each range outside the edits, as pieces; a bar already inside one stays outside its markers
  const at = new Map();
  const mark = (i, t, end) => { const x = at.get(i) ?? { close: "", open: "" }; if (end) x.close += t; else x.open += t; at.set(i, x); };
  for (const r of ranges) {
    let s = r.s;
    const piece = (a, b) => { if (b > a && clean.slice(a, b).trim()) { mark(a, `⟦${r.k}|`, false); mark(b, "⟧", true); } };
    const stops = list.filter((x) => x[1] > r.s && x[0] < r.e && x[1] > x[0]).map((x) => [x[0], x[1]]);
    for (let i = r.s; i < r.e; i++) if (isBar(clean[i])) stops.push([i, i + 1]);
    for (const [a, b] of stops.sort((x, y) => x[0] - y[0])) { piece(s, Math.max(s, a)); s = Math.max(s, b); }
    piece(s, r.e);
  }
  let out = "", i = 0, n = 0;
  while (i <= clean.length) {
    const m = at.get(i);
    if (m) out += m.close;
    let jumped = false;
    while (n < list.length && list[n][0] === i) { out += put(list[n][2]); const to = list[n][1]; n++; if (to > i) { i = to; jumped = true; break; } }
    if (jumped) continue;
    if (m) out += m.open;
    if (i < clean.length) out += put(clean[i]);
    i++;
  }
  return out;
}

// ---------- reading the text ----------
// Everything read keeps its place in the clean text (p), so redaction marks can be laid over it afterwards.
// -> { blocks, leaves, pairs, links, atoms }
export function parse(clean) {
  const st = { clean, leaves: [], pairs: [], links: [], atoms: [], tables: [], quotes: [], blocks: [] };
  const map = Array.from({ length: clean.length + 1 }, (_, i) => i);
  st.blocks = blocks(st, clean, map, false);
  st.leaves.sort((a, b) => a.s - b.s);
  return st;
}

function leaf(st, type, map, p, a, b, end, more = {}) {
  let s = map[p];
  const from = st.clean.lastIndexOf("\n", s - 1) + 1;
  if (from < s && /^ *(>>> |> ?)$/.test(st.clean.slice(from, s))) s = from; // the quote mark belongs to the line
  const at = (i) => (i > 0 ? map[i - 1] + 1 : map[i]); // where what comes before i ends
  const l = { type, s, cs: map[a], ce: b > a ? at(b) : map[a], e: end > p ? at(end) : map[p], ...more };
  if (l.e < l.ce) l.e = l.ce;
  st.leaves.push(l);
  return l;
}
const HEAD = /^(#{1,3}|-#) +(?=\S)/;
const ROW = /^ *\|.*\|[ \t]*$/, RULE = /^ *\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*$/;
const SIG = /^(::[ \t]*)(.*?)([ \t]*::[ \t]*)(.*?)([ \t]*::[ \t]*)$/;
const ITEM = /^( *)([-*]|\d{1,9}\.) +(?=\S)/, CHECK = /^( *(?:[-*] +)?)\[([ xX])\] +(?=\S)/;
const IMG = /^!\[([^\]\n]*)\]\((?:file:([a-z0-9]{6,20})|sealed:([0-5]))\)[ \t]*$/;

function fence(str, p) { // a code block starting at p -> { a, b, end, lang } or null
  if (!str.startsWith("```", p)) return null;
  const close = str.indexOf("```", p + 3);
  if (close < 0 || !str.slice(p + 3, close).trim()) return null;
  let a = p + 3, b = close, lang = "";
  const m = /^([A-Za-z0-9_+\-.#]+)[ \t]*\n/.exec(str.slice(a, close));
  if (m && str.slice(a + m[0].length, close).trim()) { lang = m[1].toLowerCase(); a += m[0].length; }
  while (str[a] === "\n") a++;
  while (b > a && str[b - 1] === "\n") b--;
  let end = close + 3;
  return { a, b, end, lang };
}

function blocks(st, str, map, quoted) {
  const out = [];
  let p = 0, para = -1;
  const flush = (to) => {
    if (para < 0) return;
    let a = para, b = to;
    while (b > a && /[\n ]/.test(str[b - 1])) b--;
    while (a < b && str[a] === "\n") a++;
    para = -1;
    if (b <= a) return;
    leaf(st, "p", map, a, a, b, b);
    out.push({ t: "p", kids: inline(st, str, map, a, b) });
  };
  while (p < str.length) {
    const code = fence(str, p);
    if (code) {
      flush(p);
      leaf(st, "code", map, p, code.a, code.b, code.end, { lang: code.lang });
      const at = []; for (let i = code.a; i < code.b; i++) at.push(map[i]);
      out.push({ t: "code", lang: code.lang, v: str.slice(code.a, code.b), at });
      p = code.end;
      if (str[p] === "\n") p++;
      continue;
    }
    let eol = str.indexOf("\n", p);
    if (eol < 0) eol = str.length;
    // a quote takes its lines before anything in them is read
    if (!quoted && /^ *>>> /.test(str.slice(p, eol))) {
      flush(p);
      const a = p + str.slice(p).indexOf(">>> ") + 4;
      st.quotes.push({ s: map[p], a: map[a], e: map[str.length] });
      out.push({ t: "quote", kids: blocks(st, str.slice(a), map.slice(a), true) });
      return out;
    }
    if (!quoted && /^ *> /.test(str.slice(p, eol))) {
      flush(p);
      let s = "", m = [], q = p;
      while (q < str.length) {
        let x = str.indexOf("\n", q); if (x < 0) x = str.length;
        const g = /^ *>(?: |$)/.exec(str.slice(q, x));
        if (!g) break;
        for (let i = q + g[0].length; i < Math.min(x + 1, str.length); i++) { s += str[i]; m.push(map[i]); }
        q = x + 1;
      }
      if (s.endsWith("\n")) { s = s.slice(0, -1); }
      m.length = s.length; m.push(s.length ? m[s.length - 1] + 1 : map[p]);
      out.push({ t: "quote", kids: blocks(st, s, m, true) });
      p = Math.min(q, str.length);
      continue;
    }
    // a code block that starts further along the line ends this line early
    for (let i = p; i < eol; i++) { if (str[i] === "\\") { i++; continue; } if (str[i] === "`" && fence(str, i)) { eol = i; break; } }
    const line = str.slice(p, eol), next = eol + (str[eol] === "\n" ? 1 : 0);
    let m;
    const block = (type, a, b, node) => { flush(p); leaf(st, type, map, p, a, b, eol); out.push(node); p = next; };
    if ((m = /^(->[ \t]*)(.*?)([ \t]*<-[ \t]*)$/.exec(line)) && m[2]) {
      const h = HEAD.exec(m[2]), a = p + m[1].length + (h ? h[0].length : 0), b = p + m[1].length + m[2].length;
      flush(p); leaf(st, "center", map, p, a, b, eol);
      out.push({ t: !h ? "p" : h[1] === "-#" ? "sub" : "h", n: h ? h[1].length : 0, center: true, kids: inline(st, str, map, a, b) });
      p = next; continue;
    }
    if ((m = HEAD.exec(line))) {
      const a = p + m[0].length;
      block("h", a, eol, { t: m[1] === "-#" ? "sub" : "h", n: m[1].length, kids: inline(st, str, map, a, eol) });
      continue;
    }
    if (/^:-{3,}:[ \t]*$/.test(line)) { block("hr", p, eol, { t: "hr" }); continue; }
    if ((m = IMG.exec(line))) {
      flush(p);
      const a = p + 2, b = a + m[1].length;
      leaf(st, "img", map, p, a, b, eol, { file: m[2] ?? null });
      out.push({ t: "img", file: m[2] ?? null, sealed: m[3] === undefined ? null : Number(m[3]), kids: inline(st, str, map, a, b) });
      p = next; continue;
    }
    if (ROW.test(line) && str[eol] === "\n") {
      let e2 = str.indexOf("\n", eol + 1); if (e2 < 0) e2 = str.length;
      if (RULE.test(str.slice(eol + 1, e2))) {
        flush(p);
        const table = { s: map[p], e: 0 }, rows = [];
        const cells = (a, b, type) => {
          const pipes = [];
          for (let i = a; i < b; i++) { if (str[i] === "\\") { i++; continue; } if (str[i] === "|" && str[i - 1] !== "|" && str[i + 1] !== "|") pipes.push(i); else if (str[i] === "|" && (pipes.length === 0 || !str.slice(i + 1, b).trim())) pipes.push(i); }
          const l = leaf(st, type, map, a, pipes[0] + 1, pipes.at(-1), b, { table, pipes: pipes.map((i) => map[i]) });
          table.e = l.e;
          const got = [];
          for (let k = 0; k + 1 < pipes.length; k++) {
            let x = pipes[k] + 1, y = pipes[k + 1];
            while (x < y && space(str[x])) x++;
            while (y > x && space(str[y - 1])) y--;
            got.push(type === "sep" ? str.slice(x, y) : inline(st, str, map, x, y));
          }
          return got;
        };
        const head = cells(p, eol, "head"), align = cells(eol + 1, e2, "sep").map((c) => (/^:.*:$/.test(c) ? "center" : /:$/.test(c) ? "right" : ""));
        p = e2 + 1;
        while (p < str.length) {
          let x = str.indexOf("\n", p); if (x < 0) x = str.length;
          if (!ROW.test(str.slice(p, x))) break;
          rows.push(cells(p, x, "row"));
          p = x + 1;
        }
        st.tables.push(table);
        out.push({ t: "table", align, head, rows });
        p = Math.min(p, str.length);
        continue;
      }
    }
    if ((m = SIG.exec(line)) && (m[2] || m[4])) {
      flush(p);
      const a = p + m[1].length, b = a + m[2].length, c = b + m[3].length, d = c + m[4].length, mid = b + m[3].indexOf("::");
      leaf(st, "sig", map, p, a, d, eol, { mid: [map[mid], map[mid] + 2] });
      const row = [inline(st, str, map, a, b), inline(st, str, map, c, d)];
      if (out.at(-1)?.t === "sig" && out.at(-1).next === p) { out.at(-1).rows.push(row); out.at(-1).next = next; } else out.push({ t: "sig", rows: [row], next });
      p = next; continue;
    }
    if ((m = CHECK.exec(line))) {
      const a = p + m[0].length;
      block("check", a, eol, { t: "check", on: m[2] !== " ", ind: m[1].match(/^ */)[0].length, kids: inline(st, str, map, a, eol) });
      continue;
    }
    if ((m = ITEM.exec(line))) {
      flush(p);
      // indented lines under an item belong to it
      let s = str.slice(p + m[0].length, eol), mm = map.slice(p + m[0].length, eol), q = next, end = eol;
      while (q < str.length && str[end] === "\n") {
        let x = str.indexOf("\n", q); if (x < 0) x = str.length;
        const t = str.slice(q, x), g = /^ {2,}(?=\S)/.exec(t);
        if (!g || ITEM.test(t) || CHECK.test(t) || t.includes("```")) break;
        s += "\n" + t.slice(g[0].length); mm.push(map[q - 1], ...map.slice(q + g[0].length, x));
        end = x; q = x + 1;
      }
      mm.push(s.length ? mm[s.length - 1] + 1 : map[end]);
      leaf(st, "li", map, p, p + m[0].length, end, end);
      const item = { ind: m[1].length, ord: /\d/.test(m[2]), num: parseInt(m[2], 10) || 0, kids: inline(st, s, mm, 0, s.length) };
      const last = out.at(-1);
      if (last?.t === "list" && last.next === p) { last.items.push(item); last.next = end + 1; } else out.push({ t: "list", items: [item], next: end + 1 });
      p = Math.min(end + (str[end] === "\n" ? 1 : 0), str.length);
      continue;
    }
    if (para < 0) para = p;
    if (eol < str.length && str[eol] !== "\n") { flush(eol); p = eol; } else p = next;
  }
  flush(str.length);
  return out;
}

// ---------- inside a line ----------
const SHRUG = "¯\\_(ツ)_/¯";
const first = (n) => { while (n?.kids?.length) n = n.kids[0]; return n; };
const last = (n) => { while (n?.kids?.length) n = n.kids.at(-1); return n; };
function dropFirst(n) { if (n.kids[0].kids?.length) { dropFirst(n.kids[0]); if (!n.kids[0].kids.length) n.kids.shift(); } else n.kids.shift(); }
const runOf = (str, i, b, ch) => { let n = 0; while (i + n < b && str[i + n] === ch) n++; return n; };
export const webLink = (u) => { try { const x = new URL(u); return ["http:", "https:"].includes(x.protocol) ? x.href : null; } catch { return null; } };

function codeClose(str, i, b) { // a `code` starting at i -> { n, close } or null
  const n = runOf(str, i, b, "`");
  for (let j = i + n; j < b;) {
    if (str[j] !== "`") { j++; continue; }
    const k = runOf(str, j, b, "`");
    if (k === n) return { n, close: j };
    j += k;
  }
  return null;
}
function closer(str, i, b, mark) { // where the formatting opened at i with mark is closed, or -1
  const n = mark.length, a = i + n, ch = mark[0];
  if (a >= b) return -1;
  if (ch === "_") {
    const run = runOf(str, i, b, "_");
    if (run > 3) return -1; // a blank to fill in
    if (run === 3 && (word(str[i - 1]) || !/[\p{L}\p{N}*~|[`\ue0f1-\ue0f6]/u.test(str[i + 3] ?? ""))) return -1;
    if (run === 1 && word(str[i - 1])) return -1;
    if (run === 2 && n === 1) return -1;
  }
  if ((ch === "_" || mark === "*") && space(str[a])) return -1;
  for (let j = a; j < b;) {
    if (str[j] === "\\") { j += 2; continue; }
    if (str[j] === "`") { const c = codeClose(str, j, b); j = c ? c.close + c.n : j + runOf(str, j, b, "`"); continue; }
    if (str[j] !== ch) { j++; continue; }
    const run = runOf(str, j, b, ch);
    if (ch === "_") {
      if (run > 3) { j += run; continue; }
      const ok = !space(str[j - 1]);
      if (n === 2 && run >= 2 && ok && j > a) { const at = j + run - 2; if (/[^\s\p{P}]/u.test(str.slice(a, at)) && !(run === 3 && word(str[j + 3]))) return at; }
      if (n === 1 && run !== 2 && ok && !word(str[j + run]) && j > a) return run === 3 ? j + 2 : j;
      j += run; continue;
    }
    if (mark === "**") { if (run >= 2 && j > a) return j + run - 2; j += run; continue; }
    if (mark === "*") { if (run % 2 && !space(str[j - 1]) && j > a) return run === 1 ? j : j + run - 1; j += run; continue; }
    if (run >= 2 && j > a) return j; // ~~ and ||
    j += run;
  }
  return -1;
}

const BLANKS = /^_{2,}(?: ?(?:\/ ?[\d_]+|[.:–-] ?__[\d_]*))+(?![\p{L}\d])/u;
const MARKS = [["**", "b"], ["__", "u"], ["~~", "s"], ["||", "spoiler"], ["*", "i"], ["_", "i"]];
function inline(st, str, map, a, b, linked = false) {
  const out = [];
  let run = "", at = -1;
  const flush = () => { if (run) out.push({ t: "x", v: run, p: at }); run = ""; };
  const text = (ch, i) => { if (run && at + run.length !== map[i]) flush(); if (!run) at = map[i]; run += ch; };
  const add = (node) => {
    flush();
    const f = first(node), l = last(out.at(-1));
    if (f?.t === "bar" && l?.t === "bar" && f.k === l.k) { if (f === node) return; dropFirst(node); if (!node.kids.length) return; }
    out.push(node);
  };
  const atom = (i, n, node) => { st.atoms.push({ s: map[i], e: map[i] + n, node }); add({ ...node, p: map[i], len: n }); };
  for (let i = a; i < b;) {
    const c = str[i], rest = () => str.slice(i, b);
    if (isBar(c)) { add({ t: "bar", k: kindOf(c), p: map[i] }); i++; continue; }
    if (c === "¯" && str.startsWith(SHRUG, i)) { for (const ch of SHRUG) text(ch, i++); continue; }
    if (c === "\\" && i + 1 < b && /[^0-9A-Za-z\s]/.test(str[i + 1]) && !isBar(str[i + 1])) { text(str[i + 1], i + 1); i += 2; continue; }
    if (c === "`") {
      const m = codeClose(str, i, b);
      if (m) {
        let x = i + m.n, y = m.close;
        if (str[x] === " " && str[y - 1] === " " && str.slice(x, y).trim()) { x++; y--; }
        st.pairs.push({ a: map[i], b: map[i] + m.n, c: map[m.close], d: map[m.close] + m.n });
        const kids = []; let v = "", p = -1;
        const end = () => { if (v) kids.push({ t: "x", v, p }); v = ""; };
        for (let j = x; j < y; j++) { if (isBar(str[j])) { end(); kids.push({ t: "bar", k: kindOf(str[j]), p: map[j] }); continue; } if (v && p + v.length !== map[j]) end(); if (!v) p = map[j]; v += str[j]; }
        end();
        add({ t: "code1", kids }); i = m.close + m.n; continue;
      }
      const n = runOf(str, i, b, "`"); for (let k = 0; k < n; k++) text("`", i++);
      continue;
    }
    if (c === "[" && !linked) {
      const m = /^\[((?:[^[\]\\]|\\[\s\S]|\[[^[\]]*\])+)\]\([ \t]*(<?)(https?:\/\/(?:[^\s()<>\ue0f0-\ue0ff]|\([^\s()<>\ue0f0-\ue0ff]*\))+)>?(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/i.exec(rest());
      const href = m && webLink(m[3]);
      if (href && !/https?:\/\//i.test(m[1])) { // words that look like another address could lie about where it goes
        const x = i + 1, y = x + m[1].length, z = i + m[0].length;
        st.links.push({ a: map[i], b: map[i] + 1, c: map[y], d: map[z - 1] + 1 });
        add({ t: "a", href, p: map[y], kids: inline(st, str, map, x, y, true) }); i = z; continue;
      }
    }
    if (c === "<") {
      const r = rest(); let m;
      if ((m = /^<t:(-?\d{1,13})(?::([tTdDfFsSR]))?>/.exec(r)) && Math.abs(Number(m[1])) <= 8640000000000) { atom(i, m[0].length, { t: "time", at: Number(m[1]), style: m[2] ?? "f" }); i += m[0].length; continue; }
      if ((m = /^<a?:(\w{2,32}):\d{15,25}>/.exec(r))) { atom(i, m[0].length, { t: "atom", v: `:${m[1]}:` }); i += m[0].length; continue; }
      if ((m = /^<(@[!&]?|#)\d{15,25}>/.exec(r))) { atom(i, m[0].length, { t: "atom", v: m[1] === "#" ? "#channel" : m[1] === "@&" ? "@role" : "@member" }); i += m[0].length; continue; }
      if ((m = /^<(\/[^:<>\n]{1,100}):\d{15,25}>/.exec(r))) { atom(i, m[0].length, { t: "atom", v: m[1] }); i += m[0].length; continue; }
      if ((m = /^<id:(\w+)>/.exec(r))) { atom(i, m[0].length, { t: "atom", v: `#${m[1]}` }); i += m[0].length; continue; }
      if (!linked && (m = /^<(https?:\/\/[^\s<>\ue0f0-\ue0ff]+)>/i.exec(r)) && webLink(m[1])) { add({ t: "a", href: webLink(m[1]), p: map[i], kids: [{ t: "x", v: m[1], p: map[i + 1] }] }); i += m[0].length; continue; }
    }
    if (!linked && (c === "h" || c === "H") && !word(str[i - 1])) {
      const m = /^https?:\/\/[^\s<>\ue0f0-\ue0ff]+/i.exec(rest());
      if (m) {
        let u = m[0].split("](")[0].replace(/(\*\*|__|~~|\|\|)+$/, "");
        for (;;) { const t = u.at(-1); if (/[.,:;"'\]*!?]/.test(t) || (t === ")" && u.split("(").length < u.split(")").length)) u = u.slice(0, -1); else break; }
        const href = /^https?:\/\/./i.test(u) && webLink(u);
        if (href) { add({ t: "a", href, p: map[i], kids: [{ t: "x", v: u, p: map[i] }] }); i += u.length; continue; }
      }
    }
    if (c === "_") { // a date or time to fill in, __/__/20__: blanks, not an underline
      const m = BLANKS.exec(rest());
      if (m) { for (let k = 0; k < m[0].length; k++) text(str[i], i++); continue; }
    }
    if ("*_~|".includes(c)) {
      const hit = MARKS.find(([m]) => str.startsWith(m, i) && i + m.length < b && closer(str, i, b, m) > 0);
      if (hit) {
        const [m, t] = hit, x = i + m.length, y = closer(str, i, b, m);
        st.pairs.push({ a: map[i], b: map[i] + m.length, c: map[y], d: map[y] + m.length });
        add({ t, kids: inline(st, str, map, x, y, linked) }); i = y + m.length; continue;
      }
      const n = runOf(str, i, b, c); for (let k = 0; k < n; k++) text(c, i++);
      continue;
    }
    text(c, i); i++;
  }
  flush();
  return out;
}

// ---------- taking redacted words out ----------
// hide: (level 1-5 or "F") => whether this reader is not to have it. -> the source with those words gone and bars in their
// place. Throws on broken markup: nothing is sent rather than something wrong.
export function cut(source, hide) {
  const { clean, ranges, errors } = scan(source);
  if (errors.length) throw new Error("broken redaction markup");
  const gone = ranges.filter((r) => hide(r.k));
  if (!gone.length) return rebuild(clean, ranges, []);
  const st = parse(clean), edits = [];
  // a range that touches part of a picture's line or a closing mark takes all of it
  const wide = [];
  for (const g of gone) {
    let { s, e, k } = g;
    for (const l of st.leaves) {
      if (l.type === "img" && s < l.e && e > l.s && (e > l.ce || s < l.cs)) { s = Math.min(s, l.s); e = Math.max(e, l.e); }
      if (l.type !== "row" && l.type !== "head" && e > l.ce && e < l.e && s < l.e) e = l.e;
      if (l.type === "code" && e > l.s && e < l.cs) e = l.cs;
      if (l.pipes && s < l.e && e > l.s) { // only a row's own | left over at either end: that's the whole row
        if (s > l.s && !/[^\s|]/.test(clean.slice(l.s, s))) s = l.s;
        if (e < l.e && !/[^\s|]/.test(clean.slice(e, l.e))) e = l.e;
      }
    }
    const before = wide.at(-1);
    if (before && s < before.e) s = before.e;
    if (e > s) wide.push({ s, e, k });
  }
  const inside = (x) => wide.some((r) => r.s <= x && x < r.e);
  // a link whose address is touched stops being one: no part of the address is left
  for (const l of st.links) {
    if (!wide.some((r) => r.s < l.d && r.e > l.c)) continue;
    for (const [a, b] of [[l.a, l.b], [l.c, l.d]]) for (let i = a; i < b; i++) if (!inside(i)) edits.push([i, i + 1, ""]);
  }
  // the same for a web address cut in two, a time or a mention: what's left of it is only text, which is fine
  for (const r of wide) edits.push([r.s, r.e, stand(st, r)]);
  return rebuild(clean, ranges.filter((r) => !hide(r.k)), edits);
}

// What goes in a hidden range's place: a bar, and the marks the text around it still needs.
function stand(st, { s, e, k }) {
  const { clean } = st, bar = barOf(k);
  const T = st.leaves.filter((l) => l.s < e && l.e > s && l.e > l.s);
  if (!T.length) return bar;
  const prefix = (l) => (l.type === "code" ? "```\n" : l.type === "head" || l.type === "row" ? clean.slice(l.s, l.cs) : clean.slice(l.s, l.cs).replace(/\d+\./, "1.").replace(/\[[xX]\]/, "[ ]"));
  const suffix = (l) => (l.type === "code" ? "\n```" : l.type === "center" ? "<-" : l.type === "sig" ? " ::" : "");
  const inner = (l) => { // the part of this leaf's words that are in the range
    const a = Math.max(s, l.cs), b = Math.min(e, l.ce), t = clean.slice(a, b);
    const marks = st.pairs.flatMap((p) => {
      const o = p.a >= a && p.b <= b, c = p.c >= a && p.d <= b;
      return o === c ? [] : o ? [[p.a, clean.slice(p.a, p.b)]] : [[p.c, clean.slice(p.c, p.d)]];
    });
    if (l.pipes) for (const x of l.pipes) if (x >= a && x < b) marks.push([x, " | "]);
    if (l.mid && l.mid[0] >= a && l.mid[1] <= b) marks.push([l.mid[0], " :: "]);
    marks.sort((x, y) => x[0] - y[0]);
    let mid = bar + marks.map(([, m]) => m + bar).join("");
    if (l.type !== "p" || !t.includes("\n")) return mid;
    const lead = /^(\n(?: *>+ ?)?)+/.exec(t)?.[0].slice(0, 8) ?? "", trail = /(\n(?: *>+ ?)?)+$/.exec(t)?.[0].slice(-8) ?? "";
    const headed = clean.slice(clean.lastIndexOf("\n", s - 1) + 1, s).trim() && !lead, tailed = clean.slice(e).split("\n")[0].trim() && !trail;
    if (!marks.length && headed && tailed && /\n[ \t]*\n/.test(t)) mid = `${bar}\n\n${bar}`;
    return lead + mid + trail;
  };
  let out = "", barred = false, prev = null;
  const body = new Set(); // tables that already have a row of bars
  for (const l of T) {
    const starts = s > l.s, whole = s <= l.s && e >= l.e, touched = s < l.ce && e > l.cs;
    const allTable = l.table && s <= l.table.s && e >= l.table.e;
    let piece;
    if (l.type === "sep") piece = allTable ? null : starts || !whole ? clean.slice(Math.max(s, l.s), Math.min(e, l.e)) : clean.slice(l.s, l.e);
    else if (allTable) piece = barred ? null : bar;
    else if (l.pipes) {
      const full = s <= l.cs && e >= l.ce;
      if (full && !starts && e >= l.e && l.type === "row" && body.has(l.table)) piece = null;
      else {
        const open = starts ? clean.slice(Math.min(s, l.cs), l.cs) : prefix(l), close = e >= l.ce ? " |" : "";
        piece = touched ? `${open}${/\s$/.test(open) || !open ? "" : " "}${inner(l)}${close}` : clean.slice(Math.max(s, l.s), Math.min(e, l.e));
        if (l.type === "row") body.add(l.table);
      }
    } else if (whole) piece = barred ? null : ["code", "hr", "img"].includes(l.type) ? bar : prefix(l) + (l.type === "sig" ? `${bar} :: ${bar}` : bar) + suffix(l);
    else if (!touched) piece = starts ? (l.type === "code" && s < l.cs ? `\n${bar}` : s >= l.ce ? `${bar}${suffix(l)}` : bar) : prefix(l) + (barred ? "" : bar);
    else {
      const open = starts ? (l.type === "code" && s < l.cs ? "\n" : "") : prefix(l);
      piece = open + inner(l) + (e >= l.e && l.e > l.ce ? suffix(l) : "");
    }
    if (piece === null) { prev = l; continue; }
    if (prev) out += /\n[ \t]*\n/.test(clean.slice(prev.e, l.s)) ? "\n\n" : "\n";
    out += piece;
    if (piece.includes(bar)) barred = true;
    prev = l;
  }
  if (!barred) out += bar;
  // the range may reach into the line breaks around what it covers
  const head = clean.slice(s, Math.max(s, T[0].s)), tail = clean.slice(Math.min(e, T.at(-1).e), e);
  if (head.includes("\n") && s > 0 && clean[s - 1] !== "\n") out = "\n" + out;
  if (tail.includes("\n")) out += /\n[ \t]*\n/.test(tail) ? "\n\n" : "\n";
  // a >>> that was covered still quotes what comes after it
  const q = st.quotes.find((x) => s <= x.s && e > x.s && e < x.e);
  if (q && !/^ *>>> /.test(out)) out = ">>> " + out;
  return out;
}

export const forLevel = (source, level) => cut(source, (k) => k === "F" || k > level); // what a reader at that level is sent
export const dropFull = (source) => cut(source, (k) => k === "F"); // what is saved

// Pictures in the text: [{ file, k }]   k: the redaction it's inside of, if any (1-5, "F") or null
export function pictures(source) {
  const { clean, ranges, errors } = scan(source);
  if (errors.length) return [];
  return parse(clean).leaves.filter((l) => l.type === "img" && l.file).map((l) => ({ file: l.file, k: ranges.find((r) => r.s < l.e && r.e > l.s && (r.e > l.ce || r.s < l.cs))?.k ?? null }));
}
// Pictures this reader may not see become a seal with a level; its caption goes too. levelOf: (file id) -> level to seal at, or null to leave it
export function sealPictures(source, levelOf) {
  const { clean, ranges, errors } = scan(source);
  if (errors.length) throw new Error("broken redaction markup");
  const edits = [];
  for (const l of parse(clean).leaves) if (l.type === "img" && l.file) { const n = levelOf(l.file); if (n !== null && n !== undefined) edits.push([l.s, l.e, `${clean.slice(l.s, l.cs).replace(/!\[$/, "")}![](sealed:${n})`]); }
  return rebuild(clean, ranges, edits);
}
// The level it takes to open each file: its own, the document's, or that of the redaction its picture is inside, whichever is
// highest. 9: no one (a picture inside a full redaction; saving drops those)
export function fileLevels({ text, level, files }) {
  const around = new Map();
  for (const p of pictures(text)) { const k = p.k === "F" ? 9 : p.k ?? 0; around.set(p.file, Math.min(around.get(p.file) ?? 9, k)); }
  return new Map(files.map((f) => [f.id, Math.max(f.level, level, around.get(f.id) ?? 0)]));
}
// A document as a reader at level `mine` gets it (they may open the document itself). Core Systems sends exactly this, and the
// preview draws exactly this. A file they can't open is { level, sealed: true } and nothing else.
export function readerCopy({ text, level, files }, mine) {
  const need = fileLevels({ text, level, files });
  const out = sealPictures(forLevel(text, mine), (id) => (!need.has(id) ? 5 : need.get(id) <= mine ? null : Math.min(5, need.get(id))));
  const left = new Set(pictures(out).map((p) => p.file)), list = [];
  for (const f of files) {
    const open = need.get(f.id) <= mine;
    if (f.inline && !(open && left.has(f.id))) continue; // the text has its seal, or nothing when it's under a bar
    list.push(open ? { id: f.id, name: f.name, type: f.type, size: f.size, level: f.level, ...(f.inline ? { inline: true } : {}) } : { level: Math.min(5, need.get(f.id)), sealed: true });
  }
  return { text: out, files: list };
}
// What to tell the writer before saving. level: the document's own (null: not picked yet)
export function review(source, level) {
  const { ranges, errors, clean } = scan(source);
  return {
    errors, full: ranges.filter((r) => r.k === "F").length, redactions: ranges.length + [...clean].filter(isBar).length,
    idle: level === null ? [] : ranges.filter((r) => r.k !== "F" && r.k <= level).map((r) => ({ ...place(String(source), r.from), k: r.k }))
  };
}

// ---------- out to Discord ----------
const SOLID = "██████";
const plainOf = (nodes) => nodes.map((n) => (n.t === "x" || n.t === "atom" ? n.v : n.t === "bar" ? SOLID : n.t === "time" ? `<t:${n.at}:${n.style}>` : plainOf(n.kids ?? []))).join("");
const noPing = (t) => t.replace(/@(everyone|here)/g, "@\u200b$1").replace(/<(@[!&]?|#)\d{15,25}>/g, (_, k) => (k === "#" ? "#channel" : k === "@&" ? "@role" : "@member"));
// -> { parts: [text], changed: [what Discord can't show and what became of it] }. reveal: copy the redacted words you can read too
export function toDiscord(source, { reveal = false, max = 2000 } = {}) {
  const { clean } = scan(reveal ? source : cut(source, () => true));
  const st = parse(clean), changed = new Set(), segs = [];
  const raw = (a, b) => noPing(clean.slice(a, b)).replace(/[\ue0f1-\ue0f6]/g, SOLID);
  let end = 0;
  const seg = (text, gap, more = {}) => segs.push({ text, gap: segs.length ? gap.replace(/[^\n]/g, "").slice(0, 2) || "\n" : "", ...more });
  const tables = new Map(), sigs = [];
  (function find(list) { for (const b of list) { if (b.t === "table") tables.set(tables.size, b); if (b.t === "sig") sigs.push(...b.rows); if (b.t === "quote") find(b.kids); } })(st.blocks);
  let tn = 0, sn = 0, done = null;
  for (const l of st.leaves) {
    const gap = clean.slice(end, l.s), mark = clean.slice(l.s, l.cs), q = /^ *(>>> |> )/.exec(mark)?.[0] ?? "";
    end = Math.max(end, l.e);
    if (l.type === "code") { seg(raw(l.cs, l.ce).replace(/```/g, "`\u200b``"), gap, { code: l.lang }); continue; }
    if (l.type === "center") { changed.add("Centred lines are plain lines"); seg(q + (/(#{1,3}|-#) +$/.exec(mark)?.[0] ?? "") + raw(l.cs, l.ce), gap); continue; }
    if (l.type === "hr") { changed.add("Dividers are a line of dashes"); seg(`${q}${"─".repeat(20)}`, gap); continue; }
    if (l.type === "check") { changed.add("Checkboxes are ☐ and ☑"); seg(mark.replace(/(?:[-*] +)?\[([ xX])\] +$/, (_, x) => (x === " " ? "☐ " : "☑ ")) + raw(l.cs, l.ce), gap); continue; }
    if (l.type === "img") { changed.add("Pictures are left out; only their captions are copied"); const t = raw(l.cs, l.ce); if (t.trim()) seg(`${q}-# ${t}`, gap); continue; }
    if (l.type === "sig") { changed.add("Signature lines sit side by side with spaces"); const r = sigs[sn++].map(plainOf); seg(q + r.join("     "), gap); continue; }
    if (l.table) {
      if (done === l.table) continue;
      done = l.table; changed.add("Tables are code blocks");
      const t = tables.get(tn++), rows = [t.head, ...t.rows].map((r) => r.map((c) => noPing(plainOf(c)).replace(/\s+/g, " ")));
      const w = t.head.map((_, i) => Math.max(3, ...rows.map((r) => (r[i] ?? "").length)));
      const line = (r) => w.map((n, i) => (r[i] ?? "").padEnd(n)).join(" | ").trimEnd();
      seg([line(rows[0]), w.map((n) => "-".repeat(n)).join("-|-"), ...rows.slice(1).map(line)].join("\n"), gap, { code: "" });
      continue;
    }
    // a line break inside formatting isn't a place to cut the message
    // Discord would underline a date's blanks
    const date = new RegExp(BLANKS.source, "gu"), t = raw(l.s, l.e).replace(/`[^`\n]+`|[^`]+/g, (x) => (x[0] === "`" ? x : x.replace(date, (m) => m.replace(/_/g, "\\_")))), stuck = st.pairs.some((p) => p.a >= l.s && p.d <= l.e && clean.slice(p.a, p.d).includes("\n"));
    if (stuck || l.type !== "p") seg(t, gap); else t.split("\n").forEach((x, i) => seg(x, i ? "\n" : gap));
  }
  const parts = [];
  let now = "";
  const push = () => { if (now.trim()) parts.push(now.replace(/^\n+|\n+$/g, "")); now = ""; };
  const chop = (t, room) => { let i = t.lastIndexOf("\n", room); if (i < room / 2) i = t.lastIndexOf(" ", room); if (i < room / 2) i = room; if (/[\ud800-\udbff]/.test(t[i - 1])) i--; return i; };
  for (const g of segs) {
    const dress = (t) => (g.code === undefined ? t : `\`\`\`${g.code}\n${t}\n\`\`\``);
    let t = g.text;
    if (now.length + g.gap.length + dress(t).length <= max) { now += g.gap + dress(t); continue; }
    push();
    while (dress(t).length > max) { const room = max - dress("").length, i = chop(t, room); parts.push(dress(t.slice(0, i))); t = t.slice(i).replace(g.code === undefined ? /^\s/ : /^\n/, ""); }
    now = dress(t);
  }
  push();
  return { parts, changed: [...changed] };
}

// ---------- in from a file ----------
// Words as they are, with just enough backslashes that none of them turn into formatting.
export function escapeText(t) {
  const plain = (s) => { const b = parse(s).blocks; return b.length === 1 && b[0].t === "p" && !b[0].center && b[0].kids.every((k) => k.t === "x" || (k.t === "a" && /^https?:/i.test(plainOf(k.kids)))) && plainOf(b[0].kids) === s.trimEnd(); };
  return String(t).replace(PRIVATE, "").split("\n").map((line) => {
    const shut = (s) => s.replace(/[⟦⟧]/g, "\\$&");
    if (!line.trim() || plain(line)) return shut(line);
    let out = line.replace(/\\/g, "\\\\").replace(/_+/g, (m, i) => (m.length > 3 ? m : m.replace(/_/g, "\\_"))).replace(/[*`~|<]|\[(?=[^\]]*\]\()/g, "\\$&");
    if (!plain2(out, line)) out = out.replace(/^(\s*)(\d+)\./, "$1$2\\.").replace(/^(\s*)([^\s\w\\])/, "$1\\$2");
    return shut(out);
  }).join("\n");
  function plain2(s, want) { const b = parse(s).blocks; return b.length === 1 && b[0].t === "p" && !b[0].center && b[0].kids.every((k) => k.t === "x" || (k.t === "a" && /^https?:/i.test(plainOf(k.kids)))) && plainOf(b[0].kids) === want.trimEnd(); }
}
export const textOf = (source) => { // the words alone, for checking nothing was lost
  const go = (list) => list.map((b) => (b.t === "code" ? b.v : b.t === "quote" ? go(b.kids) : b.t === "list" ? b.items.map((i) => plainOf(i.kids)).join("\n") : b.t === "table" ? [b.head, ...b.rows].map((r) => r.map(plainOf).join("\t")).join("\n") : b.t === "sig" ? b.rows.map((r) => r.map(plainOf).join("\t")).join("\n") : b.t === "hr" ? "" : plainOf(b.kids))).join("\n");
  return go(parse(scan(source).clean).blocks);
};
