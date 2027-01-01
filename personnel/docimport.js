// "Load from file": a DOCX, PDF, TXT or MD as formatted text for the editor. The words are kept exactly; only the look is turned into
// marks, and any line whose words wouldn't come back the same is put in without its look instead.
import { escapeText, textOf } from "./docfmt.js?v=1";

const no = (m) => { throw Object.assign(new Error(m), { shown: true }); };
const squash = (t) => t.replace(/[\s\u00a0\u200b]+/g, "");
const line = (pieces) => { // [{ t, b, i, u, s }] -> one line with its marks
  const list = [];
  for (const p of pieces) { const l = list.at(-1); if (l && ["b", "i", "u", "s"].every((k) => !l[k] === !p[k])) l.t += p.t; else if (p.t) list.push({ ...p }); }
  return list.map((p) => {
    const [, a, mid, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(p.t);
    if (!mid) return p.t;
    let t = escapeText(mid);
    if (/^_+$/.test(mid)) return p.t; // a blank stays a blank
    if (p.s) t = `~~${t}~~`; if (p.i) t = `*${t}*`; if (p.b) t = `**${t}**`; if (p.u) t = `__${t}__`;
    return a + t + z;
  }).join("");
};
const wordsOf = (pieces) => pieces.map((p) => p.t).join("");
const sure = (marked, words) => (squash(textOf(marked)) === squash(words) ? marked : escapeText(words));

export async function fromFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()), ext = (/\.(\w+)$/.exec(file.name)?.[1] ?? "").toLowerCase();
  const is = (s) => [...s].every((c, i) => bytes[i] === c.charCodeAt(0));
  if (is("PK\x03\x04")) return docx(bytes);
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) return pdf(bytes);
  let t; try { t = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { no("That file isn't plain text, so it can't be loaded."); }
  if (t.includes("\0")) no("That file isn't plain text, so it can't be loaded.");
  t = t.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  return { text: ext === "md" ? t.replace(/[⟦⟧]/g, "\\$&") : escapeText(t), notes: t.trim() ? [] : ["There's no text in it."] };
}

// ---------- Word ----------
async function unzip(b, want) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), out = {};
  let at = b.length - 22; while (at >= 0 && v.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) no("That Word file is damaged.");
  let p = v.getUint32(at + 16, true);
  for (let k = v.getUint16(at + 10, true); k > 0; k--) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), from = v.getUint32(p + 42, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + n));
    if (want.includes(name)) { const a = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), raw = b.slice(a, a + size); out[name] = how ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() : new TextDecoder().decode(raw); }
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
async function docx(bytes) {
  const z = await unzip(bytes, ["word/document.xml", "word/styles.xml", "word/numbering.xml", "word/footnotes.xml"]).catch((e) => { throw e.shown ? e : Object.assign(new Error("That Word file is damaged."), { shown: true }); });
  if (!z["word/document.xml"]) no("That isn't a Word file this can read.");
  const xml = (s) => new DOMParser().parseFromString(s, "application/xml"), W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const kid = (el, n) => [...(el?.children ?? [])].find((c) => c.localName === n), val = (el, n, a = "val") => kid(el, n)?.getAttributeNS(W, a) ?? null;
  const on = (el, n) => { const k = kid(el, n); if (!k) return null; const v = k.getAttributeNS(W, "val"); return !["0", "false", "none", "off"].includes(v ?? ""); };
  const styles = new Map(); let normal = null;
  if (z["word/styles.xml"]) for (const s of xml(z["word/styles.xml"]).getElementsByTagNameNS(W, "style")) { styles.set(s.getAttributeNS(W, "styleId"), s); if (s.getAttributeNS(W, "type") === "paragraph" && s.getAttributeNS(W, "default") === "1") normal = s; }
  const chain = (id) => { const out = []; let s = styles.get(id); while (s && out.length < 10) { out.push(s); s = styles.get(val(s, "basedOn")); } return out; };
  const nums = new Map();
  if (z["word/numbering.xml"]) {
    const d = xml(z["word/numbering.xml"]), abs = new Map([...d.getElementsByTagNameNS(W, "abstractNum")].map((a) => [a.getAttributeNS(W, "abstractNumId"), a]));
    for (const n of d.getElementsByTagNameNS(W, "num")) { const a = abs.get(val(n, "abstractNumId")); nums.set(n.getAttributeNS(W, "numId"), new Map([...(a?.children ?? [])].filter((c) => c.localName === "lvl").map((l) => [l.getAttributeNS(W, "ilvl"), { how: val(l, "numFmt"), from: Number(val(l, "start") ?? 1) }]))); }
  }
  const counts = new Map(), notes = [], foot = []; let pics = 0, raw = "";

  function pieces(p, pr) { // a paragraph's runs, its tabs drawn as the blanks they stand for
    const st = chain(val(pr, "pStyle")), stops = [pr, ...st.map((s) => kid(s, "pPr"))].map((x) => kid(x, "tabs")).find(Boolean);
    const lead = [...(stops?.children ?? [])].filter((t) => t.getAttributeNS(W, "val") !== "clear").map((t) => t.getAttributeNS(W, "leader")), out = []; let tab = 0;
    (function walk(el) {
      for (const c of el.children) {
        if (["ins", "hyperlink", "smartTag", "sdt", "sdtContent", "fldSimple", "moveTo"].includes(c.localName)) walk(c);
        if (c.localName !== "r") continue;
        const rp = kid(c, "rPr"), look = (n) => on(rp, n) ?? [...chain(val(rp, "rStyle")), ...st].map((s) => on(kid(s, "rPr"), n)).find((x) => x !== null) ?? false;
        const f = { b: look("b"), i: look("i"), u: look("u"), s: look("strike") };
        if (on(rp, "vanish")) continue;
        for (const t of c.children) {
          const add = (x, g = f) => out.push({ t: x, ...g });
          if (t.localName === "t") add(f.u && /^[\s\u00a0]{3,}$/.test(t.textContent) ? "_".repeat(t.textContent.length) : t.textContent);
          else if (t.localName === "tab") { const l = lead[Math.min(tab++, lead.length - 1)]; add(l === "underscore" || l === "heavy" || f.u ? "_".repeat(20) : l === "dot" ? ".".repeat(20) : "\t", {}); }
          else if (t.localName === "br" && t.getAttributeNS(W, "type") !== "page" || t.localName === "cr") add("\n");
          else if (t.localName === "noBreakHyphen") add("\u2011");
          else if (t.localName === "sym") { const ch = parseInt(t.getAttributeNS(W, "char"), 16) & 0xff; add({ 0xa8: "☐", 0x6f: "☐", 0xa3: "☐", 0xfe: "☑", 0xfd: "☒", 0xb7: "•" }[ch] ?? "□"); }
          else if (t.localName === "drawing" || t.localName === "pict") pics++;
          else if (t.localName === "footnoteReference") { foot.push(t.getAttributeNS(W, "id")); add(`[${foot.length}]`); }
        }
      }
    })(p);
    return out;
  }
  const centred = (pr) => [pr, ...chain(val(pr, "pStyle")).map((s) => kid(s, "pPr"))].map((x) => val(x, "jc")).find(Boolean) === "center";
  function para(p) { // -> { text, kind }
    const pr = kid(p, "pPr"), bits = pieces(p, pr);
    while (bits.length && !bits[0].t.trim() && /\t/.test(bits[0].t)) bits.shift();
    const words = wordsOf(bits);
    if (!words.trim()) return { text: "", kind: "gap" };
    raw += words;
    // one line of two: "____ <tab> ____" and the names under it
    const at = words.trim().split("\t");
    if (at.length === 2 && at.every((x) => x.trim() && x.trim().length < 70 && !x.includes("\n"))) {
      const two = [[], []]; let side = 0;
      for (const b of bits) b.t.split("\t").forEach((t, i) => { if (i) side++; if (t) two[Math.min(side, 1)].push({ ...b, t }); });
      const t = `:: ${line(two[0]).trim()} :: ${line(two[1]).trim()} ::`;
      if (squash(textOf(t)) === squash(words)) return { text: t, kind: "sig" };
    }
    const box = /^\s*([☐☑☒])\s*/.exec(words);
    if (box) {
      raw = raw.slice(0, -words.length) + words.replace(/[☐☑☒]/, "");
      let n = box[0].length; const rest = bits.map((b) => { const c = b.t.slice(n); n = Math.max(0, n - b.t.length); return { ...b, t: c }; }), w = wordsOf(rest);
      if (w.trim() && !w.includes("\n")) return { text: `[${box[1] === "☐" ? " " : "x"}] ${sure(line(rest), w).trim()}`, kind: "check" };
      raw += box[1];
    }
    const np = [pr, ...chain(val(pr, "pStyle")).map((s) => kid(s, "pPr"))].map((x) => kid(x, "numPr")).find(Boolean), num = val(np, "numId"), lvl = val(np, "ilvl") ?? "0", how = num && num !== "0" ? nums.get(num)?.get(lvl) : null;
    if (how && how.how !== "none") {
      const k = `${num}:${lvl}`, n = (counts.get(k) ?? how.from - 1) + 1; counts.set(k, n);
      for (const x of [...counts.keys()]) if (x.startsWith(`${num}:`) && Number(x.split(":")[1]) > Number(lvl)) counts.delete(x);
      return { text: `${"  ".repeat(Number(lvl))}${how.how === "bullet" ? "-" : `${n}.`} ${sure(line(bits), words).trim().replace(/\n/g, `\n${"  ".repeat(Number(lvl) + 1)}`)}`, kind: "li" };
    }
    const names = chain(val(pr, "pStyle")).map((s) => (val(s, "name") ?? "").toLowerCase()), runs = [...p.getElementsByTagNameNS(W, "r")].filter((r) => r.textContent.trim());
    const big = Math.min(...runs.map((r) => Number(val(kid(r, "rPr"), "sz") ?? chain(val(pr, "pStyle")).map((s) => val(kid(s, "rPr"), "sz")).find(Boolean) ?? val(kid(normal, "rPr"), "sz") ?? 22)));
    const hd = names.map((n) => /^heading ([1-3])/.exec(n)?.[1] ?? (n === "title" ? "1" : null)).find(Boolean) ?? (words.length < 90 && /[\p{L}\p{N}]/u.test(words) && !words.includes("\n") && runs.length ? (big >= 36 ? "1" : big >= 30 ? "2" : big >= 26 ? "3" : null) : null);
    const mid = centred(pr), put = (t) => t.split("\n").map((x) => x.trim()).filter(Boolean).map((x) => (mid ? `->${hd ? `${"#".repeat(hd)} ` : ""}${x}<-` : hd ? `${"#".repeat(hd)} ${x}` : x)).join("\n");
    const body = line(hd ? bits.map((b) => ({ ...b, b: false })) : bits).trim();
    let text = mid || hd ? put(body) : body;
    if (squash(textOf(text)) !== squash(words)) text = mid || hd ? put(escapeText(words)) : escapeText(words.trim());
    return { text, kind: mid ? "mid" : hd ? "head" : "p" };
  }
  const out = [];
  (function walk(el) {
    for (const c of el.children) {
      if (c.localName === "p") out.push(para(c));
      else if (c.localName === "sdt" || c.localName === "sdtContent") walk(c);
      else if (c.localName === "tbl") {
        const rows = [...c.children].filter((x) => x.localName === "tr").map((r) => [...r.children].filter((x) => x.localName === "tc").map((t) => [...t.getElementsByTagNameNS(W, "p")].map((p) => { const b = pieces(p, kid(p, "pPr")), w = wordsOf(b); raw += w; return sure(line(b), w).replace(/\s*[\n\t]\s*/g, " ").trim(); }).filter(Boolean).join(" ").replace(/(^|[^\\|])\|(?!\|)/g, "$1\\|")));
        const n = Math.max(0, ...rows.map((r) => r.length));
        if (n === 1) for (const r of rows) out.push({ text: r[0], kind: "p" });
        else if (n) out.push({ kind: "table", text: rows.map((r, i) => `| ${Array.from({ length: n }, (_, k) => r[k] || " ").join(" | ")} |${i ? "" : `\n|${"---|".repeat(n)}`}`).join("\n") });
      }
    }
  })(xml(z["word/document.xml"]).getElementsByTagNameNS(W, "body")[0]);
  if (foot.length && z["word/footnotes.xml"]) { const all = [...xml(z["word/footnotes.xml"]).getElementsByTagNameNS(W, "footnote")]; out.push({ text: ":---:", kind: "hr" }); foot.forEach((f, i) => { const t = (all.find((x) => x.getAttributeNS(W, "id") === f)?.textContent ?? "").trim(); raw += `[${i + 1}]${t}`; out.push({ text: `-# ${escapeText(`[${i + 1}] ${t}`)}`, kind: "li" }); }); }
  let text = "", last = null, gap = false;
  for (const p of out) {
    if (!p.text) { gap = true; continue; }
    const tight = last && !gap && ((p.kind === last && ["li", "sig", "check", "mid"].includes(p.kind)) || (p.kind === "sig" && last === "sig"));
    text += (last ? (tight || (p.kind === last && p.kind === "sig") ? "\n" : "\n\n") : "") + p.text; last = p.kind; gap = false;
  }
  if (!text) no("There's no text in that Word file.");
  if (pics) notes.push(`It has ${pics === 1 ? "a picture, which isn't" : `${pics} pictures, which aren't`} loaded: add ${pics === 1 ? "it" : "them"} with Picture.`);
  if (squash(textOf(text)) !== squash(raw)) notes.push("Some words may not have come through exactly. Compare it with the file.");
  return { text, notes };
}

// ---------- PDF ----------
async function pdf(bytes) {
  let doc;
  try { ({ doc } = await (await import("./docpdf.js?v=1")).openPdf(bytes, true)); } catch (e) { no(e.name === "PasswordException" ? "That PDF is locked with a password." : "That PDF couldn't be read."); }
  const out = []; let raw = "";
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), { items } = await page.getTextContent();
    await page.getOperatorList().catch(() => {}); // so each font's real name is known
    const look = (f) => { let name = ""; try { name = page.commonObjs.get(f)?.name ?? ""; } catch {} return { b: /bold|black|heavy|semibold/i.test(name), i: /italic|oblique/i.test(name) }; };
    const rows = [];
    for (const it of items) {
      if (!it.str) continue;
      const [x, y] = v.convertToViewportPoint(it.transform[4], it.transform[5]), size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      const str = it.str.replace(/[\uf0a8\uf06f\uf0a3\uf071\uf072]/g, "☐").replace(/[\uf0fe\uf052]/g, "☑").replace(/\uf0b7/g, "•");
      let row = rows.find((r) => Math.abs(r.y - y) < Math.min(r.size, size) * 0.4);
      if (!row) rows.push((row = { y, size, bits: [] }));
      row.size = Math.max(row.size, str.trim() ? size : 0); row.bits.push({ x, w: it.width, t: str, size, ...look(it.fontName) });
    }
    rows.sort((a, b) => a.y - b.y);
    for (const r of rows) {
      r.bits.sort((a, b) => a.x - b.x);
      const p = []; let end = null;
      for (const b of r.bits) { if (!b.t.trim()) continue; const gap = end === null ? 0 : b.x - end; if (end !== null && gap > b.size * 0.15 && !/\s$/.test(p.at(-1)?.t ?? "") && !/^\s/.test(b.t)) p.push({ t: gap > b.size * 2.5 ? "\t" : " " }); p.push({ t: b.t, b: b.b, i: b.i }); end = b.x + b.w; }
      r.p = p; r.words = wordsOf(p); r.left = r.bits.find((b) => b.t.trim())?.x ?? 0; r.right = Math.max(...r.bits.filter((b) => b.t.trim()).map((b) => b.x + b.w));
    }
    const real = rows.filter((r) => r.words.trim());
    const L = Math.min(...real.map((r) => r.left)), R = Math.max(...real.map((r) => r.right)), sizes = real.map((r) => r.size).sort((a, b) => a - b), base = sizes[sizes.length >> 1];
    const mid = (r) => Math.abs((r.left + r.right) / 2 - (L + R) / 2) < 6 && r.left - L > 12 && R - r.right > 12;
    let prev = null;
    for (const r of real) {
      raw += r.words;
      const words = r.words.trim(), two = words.split(/\t+|(?<=_{4}) {2,}(?=_{4})| {5,}/).map((x) => x.trim()).filter(Boolean), c = mid(r), head = r.size > base * 1.5 ? "# " : r.size > base * 1.2 ? "## " : "";
      const wide = prev ? r.y - prev.y > Math.max(prev.size, r.size) * 1.75 : false;
      let text, kind = "p";
      const box = /^([☐☑☒])\s*(.+)$/.exec(words);
      if (two.length === 2 && two.every((x) => x.length < 60) && !head) { text = `:: ${escapeText(two[0])} :: ${escapeText(two[1])} ::`; kind = "sig"; }
      else if (box) { text = `[${box[1] === "☐" ? " " : "x"}] ${escapeText(box[2])}`; kind = "check"; raw = raw.replace(/[☐☑☒](?=[^☐☑☒]*$)/, ""); }
      else if (/^[•▪◦‣]\s+/.test(words)) { text = `- ${escapeText(words.replace(/^[•▪◦‣]\s+/, ""))}`; kind = "li"; raw = raw.replace(/[•▪◦‣](?=[^•▪◦‣]*$)/, ""); }
      else { const t = sure(line(head ? r.p.map((p) => ({ ...p, b: false })) : r.p).trim(), words); text = c ? `->${head}${t}<-` : head + t; kind = c ? "mid" : head ? "head" : "p"; }
      // a line that ran to the edge goes on in the next one
      const on = prev && kind === "p" && !wide && ((prev.kind === "p" && Math.abs(prev.left - r.left) < 30) || prev.kind === "check" || prev.kind === "li") && prev.right > R - (R - L) * 0.14 && !/_{4,}$/.test(prev.words.trim()) && !/^_{4,}/.test(words) && Math.abs(prev.size - r.size) < 1;
      // centred text that filled its first line
      const midOn = prev && kind === "mid" && !head && !wide && prev.kind === "p" && Math.abs(prev.size - r.size) < 1 && prev.right > R - (R - L) * 0.14 && Math.abs((prev.left + prev.right) / 2 - (r.left + r.right) / 2) < 8;
      if (midOn) { const l = out.at(-1), a = l.p.concat({ t: " " }, r.p); l.p = a; l.kind = "mid"; l.text = `->${sure(line(a).trim(), wordsOf(a))}<-`; r.kind = "p"; }
      else if (on) { const l = out.at(-1), a = l.p.concat({ t: " " }, r.p); l.p = a; l.text = prev.kind === "p" ? sure(line(a).trim(), wordsOf(a)) : `${l.text} ${escapeText(words)}`; r.kind = prev.kind; }
      else { out.push({ text, kind, p: r.p, gap: !prev || wide || kind !== prev.kind || kind === "head" }); r.kind = kind; }
      prev = r;
    }
    if (out.length && n < doc.numPages) out.push({ text: "", gap: true });
  }
  await doc.loadingTask?.destroy?.();
  if (!squash(raw)) return { text: "", notes: ["This PDF has no readable text: its pages are pictures, like a scan. It can only be attached, not turned into text."] };
  let text = "", gap = false;
  for (const o of out) { if (!o.text) { gap = true; continue; } text += (text ? (o.gap || gap ? "\n\n" : "\n") : "") + o.text; gap = false; }
  const notes = ["PDFs don't say where paragraphs end, so check the line breaks."];
  if (squash(textOf(text)) !== squash(raw)) notes.push("Some words may not have come through exactly. Compare it with the file.");
  return { text, notes };
}
