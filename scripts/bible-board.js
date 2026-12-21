// Builds the Bible's Detective Board (canon/bible-board.json) from the Bible web's data
// (the <script id="data"> in canon/bible-web.html), so the two never disagree.
//   node scripts/bible-board.js
// Every section of the web becomes a group, every event a card in it, every named character a person
// card, and every link a string. Nothing is written by hand: titles, summaries and KJV quotes are the
// web's own. Scripture only: the web's lore row (the Ledger, the Leaf, ...) and its links are left out;
// they're on the Connection Web.
// The Detective Board opens it at detective/?board=bible.
"use strict";
const fs = require("fs");
const path = require("path");
const top = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(top, "canon/bible-web.html"), "utf8");
const m = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
if (!m) throw new Error("No data in canon/bible-web.html");
const WEB = JSON.parse(m[1]);
const D = { lanes: WEB.lanes.filter((l) => l.id !== "lore") };
D.clusters = WEB.clusters.filter((c) => D.lanes.some((l) => l.id === c.lane));
D.events = WEB.events.filter((e) => D.clusters.some((c) => c.id === e.cluster));
D.links = WEB.links;

const SITE = "https://remnantactual.github.io/RemnantDivision/canon/";
const href = (a) => SITE + (String(a).startsWith("bible.html") ? a : "#" + a);
const GREEN = "#4ef08a", CYAN = "#1ff2ff";
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Sizes on the board. Cards are 240 wide; an event card is about 200 tall, a person card about 360.
const CW = 240, EV_W = 290, EV_H = 250, P_W = 270, P_H = 400, GAP = 120, LANE_PAD = 150;
const ROWS = 3; // events per column in a section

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
const homeLane = new Map();
const laneOrder = D.lanes.map((l) => l.id);
for (const [n, w] of who) {
  // Most appearances wins; on a tie, the earlier row.
  const best = [...w.lanes].sort((a, b) => b[1] - a[1] || laneOrder.indexOf(a[0]) - laneOrder.indexOf(b[0]))[0][0];
  homeLane.set(n, best);
}

let y = 0;
for (const lane of D.lanes) {
  const cast = [...who.keys()].filter((n) => homeLane.get(n) === lane.id)
    .sort((a, b) => who.get(b).count - who.get(a).count || a.localeCompare(b));
  const castRows = 2, castCols = Math.ceil(cast.length / castRows);
  const castW = castCols * P_W;
  const clusters = D.clusters.filter((c) => c.lane === lane.id);
  const evRows = Math.min(ROWS, Math.max(...clusters.map((c) => D.events.filter((e) => e.cluster === c.id).length)));
  const laneH = Math.max(castRows * P_H, evRows * EV_H) + LANE_PAD;

  // The row's title card, at its left edge.
  nodes.push({
    id: "row-" + lane.id, type: "note", x: -castW - 420, y: y + 40, w: 300, z: z++,
    title: "", text: `${lane.title.toUpperCase()}\n${lane.note}`,
    color: CYAN,
  });

  // The cast, in a block to the left of the row's sections.
  cast.forEach((n, i) => {
    const w = who.get(n);
    nodes.push({
      id: "p-" + slug(n), type: "person", x: -castW + Math.floor(i / castRows) * P_W - 60, y: y + (i % castRows) * P_H, w: CW, z: z++,
      title: n, status: "Named", text: `Named in ${w.count} event${w.count > 1 ? "s" : ""} on the Bible web.`,
      fields: [{ id: "f-ev", label: "Events", type: "number", show: true, red: false, value: String(w.count) }],
    });
  });

  // The sections, left to right, each a group of event cards in columns of up to three.
  let x = 0;
  for (const c of clusters) {
    const evs = D.events.filter((e) => e.cluster === c.id);
    const cols = Math.ceil(evs.length / evRows);
    evs.forEach((e, i) => {
      const n = {
        id: e.id, type: "event", x: x + 30 + Math.floor(i / evRows) * EV_W, y: y + 50 + (i % evRows) * EV_H, w: CW, z: z++,
        title: e.title, text: e.summary, f: {},
        quotes: e.quote ? [{ id: "q-" + e.id, text: e.quote, date: "" }] : [],
        sources: href(e.anchor),
      };
      nodes.push(n); evById.set(e.id, n);
    });
    groups.push({ id: "g-" + c.id, name: c.title, x, y: y - 10, w: cols * EV_W + 50, h: evRows * EV_H + 70, color: GREEN });
    x += cols * EV_W + 50 + GAP;
  }
  y += laneH;
}

// Strings between events, as the web has them. A link the texts don't state outright is dashed.
const LABEL = { "leads-to": "leads to", cause: "causes", references: "quotes", echo: "echoes", "part-of": "part of" };
let li = 0;
for (const l of D.links) {
  if (!evById.has(l.from) || !evById.has(l.to)) continue;
  links.push({ id: "l-" + li++, a: l.from, b: l.to, label: LABEL[l.kind] || l.kind, rel: "", color: "auto", status: l.explicit ? "confirmed" : "suspected" });
}
// Strings from each character to the events they're named in.
for (const e of D.events) for (const n of e.characters || []) links.push({ id: "l-" + li++, a: "p-" + slug(n), b: e.id, label: "", rel: "", color: "auto", status: "confirmed" });

nodes.unshift({
  id: "how", type: "note", x: -1900, y: -560, w: 380, z: z++, color: CYAN, title: "",
  text: "THE BIBLE, AS A CASE BOARD\n> Each row is a stretch of the storyline, Genesis to Revelation.\n> Each box is a section; each card an event, with its King James quote and a link to the verse.\n> Strings: leads to, causes, quotes, echoes. Dashed means the order follows the storyline, not a statement in one text.\n> People are on the left of the row they appear in most. Their strings run to every event they're named in.\n> Use Focus or search (/) to follow one person.\n\nBuilt from the Bible web, scripture only. Edit freely: it's your copy.",
});

const board = {
  id: "canon-bible", name: "The Bible", created: Date.parse("2026-12-21T00:00:00Z"), locked: false,
  nodes, links, groups, pins: ["p-god", "p-jesus"].filter((id) => nodes.some((n) => n.id === id)), secrets: [], log: [], images: {},
  view: { x: 0, y: 0, z: 1 },
  tpl: { fields: [{ label: "Events", type: "number", show: true }], statuses: ["Named"] },
};
const out = path.join(top, "canon/bible-board.json");
fs.writeFileSync(out, JSON.stringify({ app: "detective-board", version: 3, board }) + "\n");
console.log(`${nodes.length} cards (${who.size} people, ${evById.size} events), ${links.length} strings, ${groups.length} groups -> ${path.relative(top, out)}`);
