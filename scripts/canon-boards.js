// Builds Canon's prebuilt Detective Boards from the webs' data, so the boards and the data never disagree.
//   node scripts/canon-boards.js
// - The Verse (canon/verse-board.json), from canon/verse-web.json: every event in the verse and what it
//   touches. It replaced the old connection web page; detective/?board=verse opens it.
// - The Bible (canon/bible-board.json), from canon/bible-web.json (the old Bible web's data), scripture
//   only (its lore row is on the Verse board). It replaced the Bible web page;
//   detective/?board=bible opens it.
// Every section becomes a group, every event a card in it, every named character a person card, and every
// link a string. Nothing is written by hand: titles, summaries and quotes are the data's own.
"use strict";
const fs = require("fs");
const path = require("path");
const top = path.resolve(__dirname, "..");

const SITE = "https://remnantactual.github.io/RemnantDivision/canon/";
const href = (a) => SITE + (String(a).startsWith("bible.html") ? a : "#" + a);
const GREEN = "#4ef08a", CYAN = "#1ff2ff";
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const BOOKS = new Map(JSON.parse(fs.readFileSync(path.join(top, "canon/bible/books.json"), "utf8")).map((b) => [b.id, b.name]));
// A Bible event's reference: the one its summary ends with, e.g. "(Joshua 3:7–17)", or else its verse link.
function refOf(e) {
  const m = /\(([1-3]?\s?[A-Z][A-Za-z ]+ \d+(?::[\d–,: -]+)?)\)\s*$/.exec(e.summary || "");
  if (m) return m[1].trim();
  const a = /^bible\.html#([1-3]?[A-Za-z]+)\.(\d+)(?:\.(\d+))?/.exec(e.anchor || "");
  return a && BOOKS.has(a[1]) ? `${BOOKS.get(a[1])} ${a[2]}${a[3] ? ":" + a[3] : ""}` : "";
}
const LABEL = { "leads-to": "leads to", cause: "causes", references: "quotes", echo: "echoes", "part-of": "part of" };

// Sizes on the board. Cards are 240 wide; an event card is about 200 tall, a person card about 360.
const CW = 240, EV_W = 290, EV_H = 250, P_W = 270, P_H = 400, GAP = 120, LANE_PAD = 150;
const ROWS = 3; // events per column in a section

// D: {lanes, clusters, events, links}. opt: {id, name, source, how, laneColor(lane) -> group color}
function build(D, opt) {
  const nodes = [], links = [], groups = [];
  let z = 1;
  const evById = new Map();

  // Who appears where: each character gets one card, in the row where they appear most.
  const who = new Map(); // name -> {count, lanes: Map}
  const clusterOf = new Map(D.clusters.map((c) => [c.id, c]));
  for (const e of D.events) {
    const lane = clusterOf.get(e.cluster).lane;
    for (const n of e.characters || []) {
      const w = who.get(n) || { count: 0, lanes: new Map() };
      w.count++; w.lanes.set(lane, (w.lanes.get(lane) || 0) + 1);
      who.set(n, w);
    }
  }
  const laneOrder = D.lanes.map((l) => l.id);
  const homeLane = new Map();
  for (const [n, w] of who) {
    // Most appearances wins; on a tie, the earlier row.
    homeLane.set(n, [...w.lanes].sort((a, b) => b[1] - a[1] || laneOrder.indexOf(a[0]) - laneOrder.indexOf(b[0]))[0][0]);
  }

  // The timeline's story order: rows in board order, events in the order the data lists them. No dates.
  let seq = 0;
  let y = 0;
  for (const lane of D.lanes) {
    const clusters = D.clusters.filter((c) => c.lane === lane.id);
    if (!clusters.length) continue;
    const cast = [...who.keys()].filter((n) => homeLane.get(n) === lane.id)
      .sort((a, b) => who.get(b).count - who.get(a).count || a.localeCompare(b));
    const castRows = 2, castW = Math.ceil(cast.length / castRows) * P_W;
    const evRows = Math.min(ROWS, Math.max(...clusters.map((c) => D.events.filter((e) => e.cluster === c.id).length)));
    const laneH = Math.max(cast.length ? castRows * P_H : 0, evRows * EV_H) + LANE_PAD;
    const color = opt.laneColor(lane.id);

    // The row's title card, at its left edge.
    nodes.push({ id: "row-" + lane.id, type: "note", x: -castW - 420, y: y + 40, w: 300, z: z++, title: "", text: `${lane.title.toUpperCase()}\n${lane.note}`, color: CYAN });

    // The cast, in a block to the left of the row's sections.
    cast.forEach((n, i) => {
      const w = who.get(n);
      nodes.push({
        id: "p-" + slug(n), type: "person", x: -castW + Math.floor(i / castRows) * P_W - 60, y: y + (i % castRows) * P_H, w: CW, z: z++,
        title: n, status: "Named", text: `Named in ${w.count} event${w.count > 1 ? "s" : ""} on ${opt.source}.`,
        fields: [{ id: "f-ev", label: "Events", type: "number", show: true, red: false, value: String(w.count) }],
      });
    });

    // The sections, left to right, each a group of event cards in columns of up to three.
    let x = 0;
    for (const c of clusters) {
      const evs = D.events.filter((e) => e.cluster === c.id);
      const cols = Math.ceil(evs.length / evRows);
      evs.forEach((e, i) => {
        const quotes = [e.quote, e.also].filter(Boolean).map((t, k) => ({ id: `q-${e.id}-${k}`, text: t, date: "" }));
        const n = {
          id: e.id, type: "event", x: x + 30 + Math.floor(i / evRows) * EV_W, y: y + 50 + (i % evRows) * EV_H, w: CW, z: z++,
          title: e.title, text: e.summary, quotes,
          f: { seq: String(++seq), era: lane.title, part: c.title, ...(refOf(e) ? { ref: refOf(e) } : {}) }, sources: href(e.anchor),
        };
        nodes.push(n); evById.set(e.id, n);
      });
      groups.push({ id: "g-" + c.id, name: c.title, x, y: y - 10, w: cols * EV_W + 50, h: evRows * EV_H + 70, color });
      x += cols * EV_W + 50 + GAP;
    }
    y += laneH;
  }

  // Strings between events, as the data has them. A link the texts don't state outright is dashed.
  let li = 0;
  for (const l of D.links) {
    if (!evById.has(l.from) || !evById.has(l.to)) continue;
    links.push({ id: "l-" + li++, a: l.from, b: l.to, label: LABEL[l.kind] || l.kind, rel: "", color: "auto", status: l.explicit ? "confirmed" : "suspected" });
  }
  // Strings from each character to the events they're named in.
  for (const e of D.events) for (const n of e.characters || []) links.push({ id: "l-" + li++, a: "p-" + slug(n), b: e.id, label: "", rel: "", color: "auto", status: "confirmed" });

  nodes.unshift({ id: "how", type: "note", x: -1900, y: -560, w: 380, z: z++, color: CYAN, title: "", text: opt.how });
  // The two people named most go on the watchlist.
  const pins = [...who].sort((a, b) => b[1].count - a[1].count).slice(0, 2).map(([n]) => "p-" + slug(n));

  const board = {
    id: opt.id, name: opt.name, created: Date.parse("2026-12-21T00:00:00Z"), locked: false,
    nodes, links, groups, pins, secrets: [], log: [], images: {}, view: { x: 0, y: 0, z: 1 },
    tpl: { fields: [{ label: "Events", type: "number", show: true }], statuses: ["Named"] },
  };
  const out = path.join(top, opt.file);
  // v changes whenever the board does, so the Detective Board knows to update copies people already have.
  const v = require("crypto").createHash("sha1").update(JSON.stringify(board)).digest("hex").slice(0, 12);
  fs.writeFileSync(out, JSON.stringify({ app: "detective-board", version: 3, v, board }) + "\n");
  console.log(`${opt.name}: ${nodes.length} cards (${who.size} people, ${evById.size} events), ${links.length} strings, ${groups.length} groups -> ${opt.file}`);
}

const STRINGS = "> Strings: leads to, causes, quotes, echoes. Dashed means the link isn't stated outright in one text.\n"
  + "> People are on the left of the row they appear in most. Their strings run to every event they're named in.\n"
  + "> Use Focus or search (/) to follow one person.\n> View → Timeline lists the events in story order, with their references. There are no calendar dates.";

// The Verse: the old connection web. The Ledger and the Leaf sit right under the Bible, since most of their strings run to it.
{
  const D = JSON.parse(fs.readFileSync(path.join(top, "canon/verse-web.json"), "utf8"));
  const order = ["bible", "ledger", "record", "story", "unplaced"];
  D.lanes.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
  build(D, {
    id: "canon-verse", name: "The Verse", file: "canon/verse-board.json", source: "the Verse board",
    laneColor: (id) => (id === "bible" ? CYAN : GREEN),
    how: "THE VERSE, AS A CASE BOARD\n> Every event in the verse and what it touches.\n> Each row is one list: the Bible (cyan boxes, canon, unaltered), the Ledger and the Leaf, the record, the story, and canon with no place yet.\n"
      + "> Each box is a section; each card an event, with its quote and a link to its source.\n" + STRINGS + "\n\nBuilt from Canon's data. Edit freely: it's your copy.",
  });
}

// The Bible: scripture only.
{
  const WEB = JSON.parse(fs.readFileSync(path.join(top, "canon/bible-web.json"), "utf8"));
  const D = { lanes: WEB.lanes.filter((l) => l.id !== "lore"), links: WEB.links };
  D.clusters = WEB.clusters.filter((c) => D.lanes.some((l) => l.id === c.lane));
  D.events = WEB.events.filter((e) => D.clusters.some((c) => c.id === e.cluster));
  build(D, {
    id: "canon-bible", name: "The Bible", file: "canon/bible-board.json", source: "the Bible board",
    laneColor: () => GREEN,
    how: "THE BIBLE, AS A CASE BOARD\n> Each row is a stretch of the storyline, Genesis to Revelation.\n> Each box is a section; each card an event, with its King James quote and a link to the verse.\n"
      + STRINGS + "\n\nBuilt from Canon's Bible data, scripture only. Edit freely: it's your copy.",
  });
}
