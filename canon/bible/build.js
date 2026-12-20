#!/usr/bin/env node
/* Build bible/books.json and bible/<id>.json from three public-domain sources.
 *
 *   node bible/build.js [KJV.json] [ASV.json] [web-json-dir]
 *
 * Defaults point at the scratch copies used when this was first built; pass paths to rebuild.
 * Sources:
 *   KJV, ASV : scrollmapper/bible_databases formats/json (KJV.json, ASV.json)
 *   WEB      : npm world-english-bible@1.0.1 (TehShrike), json/<book>.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const N = require('./normalize.js');

const SCRATCH = '/tmp/claude-0/s/138499803901/scratchpad';
const KJV_PATH = process.argv[2] || path.join(SCRATCH, 'src/KJV.json');
const ASV_PATH = process.argv[3] || path.join(SCRATCH, 'src/ASV.json');
const WEB_DIR = process.argv[4] || path.join(SCRATCH, 'webpkg/package/json');
const OUT = __dirname;

// Tier thresholds (see README.md)
const T_AGREE = 0.6;
const T_CLOSE = 0.35;

const BOOKS = [
  ['Gen', 'Genesis'], ['Exod', 'Exodus'], ['Lev', 'Leviticus'], ['Num', 'Numbers'], ['Deut', 'Deuteronomy'],
  ['Josh', 'Joshua'], ['Judg', 'Judges'], ['Ruth', 'Ruth'], ['1Sam', '1 Samuel'], ['2Sam', '2 Samuel'],
  ['1Kgs', '1 Kings'], ['2Kgs', '2 Kings'], ['1Chr', '1 Chronicles'], ['2Chr', '2 Chronicles'], ['Ezra', 'Ezra'],
  ['Neh', 'Nehemiah'], ['Esth', 'Esther'], ['Job', 'Job'], ['Ps', 'Psalms'], ['Prov', 'Proverbs'],
  ['Eccl', 'Ecclesiastes'], ['Song', 'Song of Solomon'], ['Isa', 'Isaiah'], ['Jer', 'Jeremiah'], ['Lam', 'Lamentations'],
  ['Ezek', 'Ezekiel'], ['Dan', 'Daniel'], ['Hos', 'Hosea'], ['Joel', 'Joel'], ['Amos', 'Amos'],
  ['Obad', 'Obadiah'], ['Jonah', 'Jonah'], ['Mic', 'Micah'], ['Nah', 'Nahum'], ['Hab', 'Habakkuk'],
  ['Zeph', 'Zephaniah'], ['Hag', 'Haggai'], ['Zech', 'Zechariah'], ['Mal', 'Malachi'],
  ['Matt', 'Matthew'], ['Mark', 'Mark'], ['Luke', 'Luke'], ['John', 'John'], ['Acts', 'Acts'],
  ['Rom', 'Romans'], ['1Cor', '1 Corinthians'], ['2Cor', '2 Corinthians'], ['Gal', 'Galatians'], ['Eph', 'Ephesians'],
  ['Phil', 'Philippians'], ['Col', 'Colossians'], ['1Thess', '1 Thessalonians'], ['2Thess', '2 Thessalonians'],
  ['1Tim', '1 Timothy'], ['2Tim', '2 Timothy'], ['Titus', 'Titus'], ['Phlm', 'Philemon'], ['Heb', 'Hebrews'],
  ['Jas', 'James'], ['1Pet', '1 Peter'], ['2Pet', '2 Peter'], ['1John', '1 John'], ['2John', '2 John'],
  ['3John', '3 John'], ['Jude', 'Jude'], ['Rev', 'Revelation']
];
if (BOOKS.length !== 66) throw new Error('book table must have 66 entries');

// scrollmapper names: "I Samuel", "III John", "Revelation of John"
function smKey(name) {
  return name.replace(/^III /, '3 ').replace(/^II /, '2 ').replace(/^I /, '1 ')
    .replace(/^Revelation of John$/, 'Revelation');
}
// npm file names: books-of-the-bible names lowercased, spaces removed
function webFile(name) { return name.toLowerCase().replace(/\s+/g, '') + '.json'; }

function clean(s) {
  return String(s).replace(/[\u00a0\u2000-\u200b\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- load KJV / ASV ----------
function loadSM(file, tag) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const map = new Map();
  for (const b of d.books) {
    const ch = new Map();
    for (const c of b.chapters) {
      const vs = new Map();
      for (const v of c.verses) vs.set(v.verse, clean(v.text));
      ch.set(c.chapter, vs);
    }
    map.set(smKey(b.name), ch);
  }
  return { title: d.translation, map };
}
const KJV = loadSM(KJV_PATH, 'kjv');
const ASV = loadSM(ASV_PATH, 'asv');
const fixes = { kjvDash: 0, asvSelah: 0, asvAcrostic: 0 };

// KJV: names are joined with an en dash in this file (Beth–el, Tubal–cain); print them with a hyphen.
for (const ch of KJV.map.values()) for (const vs of ch.values()) for (const [n, t] of vs) {
  const u = t.replace(/([A-Za-z])\u2013(?=[A-Za-z])/g, '$1-');
  if (u !== t) { fixes.kjvDash++; vs.set(n, u); }
}
// ASV: "Selah" (and "Higgaion. Selah") carries an unmatched "[" in this file; drop the stray bracket.
for (const ch of ASV.map.values()) for (const vs of ch.values()) for (const [n, t] of vs) {
  const u = t.replace(/\[(?=(Higgaion\. )?Selah)/g, '').replace(/\[Sel$/, 'Selah');
  if (u !== t) { fixes.asvSelah++; vs.set(n, u); }
}
// ASV Psalm 119: the acrostic heading of each stanza ("ב BETH.") sits at the END of the previous
// stanza's last verse. Move it to the start of the verse it heads (KJV's placement).
{
  const ps = ASV.map.get('Psalms').get(119);
  for (const [n, t] of [...ps]) {
    const m = t.match(/\s*([\u05d0-\u05ea] [A-Z]+\.)$/);
    if (m && ps.has(n + 1)) {
      ps.set(n, t.slice(0, m.index).trim());
      ps.set(n + 1, m[1] + ' ' + ps.get(n + 1));
      fixes.asvAcrostic++;
    }
  }
}

// ---------- load WEB ----------
const webHeaders = [];
function loadWEB(name) {
  const file = path.join(WEB_DIR, webFile(name));
  const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ch = new Map();
  let pendingHeader = null;
  for (const x of arr) {
    if (x.type === 'header') {
      // Psalm superscriptions. KJV/ASV include them in verse 1 here, so do the same for WEB.
      // Strip translator footnotes appended after "*".
      // Psalm 119 stanza names ("BET") get a period, like KJV/ASV "ב BETH.".
      pendingHeader = clean(String(x.value).replace(/\s*\*.*$/, ''));
      if (/^[A-Z]+$/.test(pendingHeader)) pendingHeader += '.';
      continue;
    }
    if (x.type !== 'paragraph text' && x.type !== 'line text') continue;
    if (!ch.has(x.chapterNumber)) ch.set(x.chapterNumber, new Map());
    const vs = ch.get(x.chapterNumber);
    let val = x.value;
    if (pendingHeader && clean(val)) {
      webHeaders.push(`${name} ${x.chapterNumber}:${x.verseNumber}`);
      val = pendingHeader + ' ' + val;
      pendingHeader = null;
    }
    vs.set(x.verseNumber, (vs.get(x.verseNumber) || '') + ' ' + val);
  }
  for (const vs of ch.values()) for (const [n, t] of vs) vs.set(n, clean(t));
  return ch;
}

// ---------- scoring ----------
function score(texts) {
  const sets = texts.map(t => new Set(N.words(t)));
  const union = new Set();
  sets.forEach(s => s.forEach(w => union.add(w)));
  const core = [...sets[0]].filter(w => sets[1].has(w) && sets[2].has(w));
  const agree = union.size ? core.length / union.size : 1;
  return { core, agree };
}

// ---------- build ----------
const books = [];
const stats = { verses: 0, tiers: { agree: 0, close: 0, differ: 0, missing: 0 }, missing: [], byTestament: {} };
let totalBytes = 0;
const markupRe = /[<>{}\u00b6]|\\[a-z]|\bH\d{2,4}\b|\bG\d{2,4}\b/;
const markupHits = [];

BOOKS.forEach(([id, name], bi) => {
  const k = KJV.map.get(name), a = ASV.map.get(name);
  const w = loadWEB(name);
  if (!k || !a || !w) throw new Error('missing book in a source: ' + name + ' ' + [!!k, !!a, !!w]);
  const nCh = Math.max(...k.keys(), ...a.keys(), ...w.keys());
  const chapters = [];
  for (let c = 1; c <= nCh; c++) {
    const kc = k.get(c) || new Map(), ac = a.get(c) || new Map(), wc = w.get(c) || new Map();
    const nums = [...new Set([...kc.keys(), ...ac.keys(), ...wc.keys()])].sort((x, y) => x - y);
    const out = [];
    for (const v of nums) {
      const rec = { v, kjv: kc.get(v) || '', asv: ac.get(v) || '', web: wc.get(v) || '' };
      for (const t of ['kjv', 'asv', 'web']) if (markupRe.test(rec[t])) markupHits.push(`${id}.${c}.${v} ${t}`);
      const missing = ['kjv', 'asv', 'web'].filter(t => !rec[t]);
      if (missing.length) {
        rec.agree = 0; rec.tier = 'missing'; rec.core = []; rec.missing = missing;
        stats.missing.push(`${id} ${c}:${v} missing ${missing.join('+')}`);
      } else {
        const s = score([rec.kjv, rec.asv, rec.web]);
        rec.agree = Math.round(s.agree * 100) / 100;
        rec.tier = s.agree >= T_AGREE ? 'agree' : s.agree >= T_CLOSE ? 'close' : 'differ';
        rec.core = s.core; rec.missing = [];
      }
      stats.verses++; stats.tiers[rec.tier]++;
      out.push(rec);
    }
    chapters.push(out);
  }
  const t = bi < 39 ? 'OT' : 'NT';
  books.push({ id, name, t, chapters: nCh });
  const json = JSON.stringify({ id, name, chapters });
  fs.writeFileSync(path.join(OUT, id + '.json'), json);
  totalBytes += Buffer.byteLength(json);
});

const bj = JSON.stringify(books);
fs.writeFileSync(path.join(OUT, 'books.json'), bj);
totalBytes += Buffer.byteLength(bj);

// ---------- report ----------
console.log('KJV source title:', KJV.title);
console.log('ASV source title:', ASV.title);
console.log('fixes:', fixes, 'WEB psalm headers prepended:', webHeaders.length);
console.log('markup hits:', markupHits.length, markupHits.slice(0, 10));
console.log('books:', books.length, 'verses:', stats.verses);
console.log('tiers:', stats.tiers);
console.log('missing verses (' + stats.missing.length + '):');
stats.missing.forEach(m => console.log('  ' + m));
console.log('json bytes:', totalBytes);
module.exports = { stats };
