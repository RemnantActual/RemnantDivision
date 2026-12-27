// NULL ROUTE: the Outer Heaven board's arrow-code game. The board loads this file the first time
// the tab opens. Everything here is kept inside #nr, so none of it touches the rest of the page.
(() => {
"use strict";
const box = document.getElementById("game-box");
const up = '<svg viewBox="0 0 24 24"%S aria-hidden="true"><path d="M12 4 20 14h-5v6H9v-6H4z"/></svg>';
const arrow = (deg) => up.replace("%S", deg ? ` style="transform:rotate(${deg}deg)"` : "");

const css = `
#nr { --rule2: var(--rule-hi); --red: #ff4d5e; --ice: #7fd8ff; padding: 26px 0 8px; }
/* The board's accent is red under that faction (see FRONT in index.html), so Mirror nodes go amber to stay apart. */
:root[data-front="automatons"] #nr { --red: #ffb22e; }
#nr * { min-width: 0; }
#nr button { font: inherit; color: inherit; cursor: pointer; }
#nr :focus-visible { outline: 2px solid var(--green); outline-offset: 3px; }
#nr .game { position: relative; border: 1px solid var(--rule2); background: var(--panel); }
#nr .game::before, #nr .game::after { content: ""; position: absolute; width: 16px; height: 16px; border: 0 solid var(--green); pointer-events: none; z-index: 3; }
#nr .game::before { top: -6px; left: -6px; border-width: 2px 0 0 2px; }
#nr .game::after { right: -6px; bottom: -6px; border-width: 0 2px 2px 0; }
#nr .stats { display: flex; align-items: center; gap: 6px 18px; flex-wrap: wrap; padding: 10px 12px; border-bottom: 1px solid var(--rule); font: 13px/1.2 var(--mono); color: var(--muted); }
#nr .stats b { display: inline-block; min-width: 1.6ch; font: 700 17px/1 var(--display); font-variant-numeric: tabular-nums; color: var(--text); margin-right: 5px; }
#nr .stats b#nr-sTime { min-width: 3.4ch; }
#nr .stats .pause { margin-left: auto; min-width: 44px; min-height: 36px; border: 1px solid var(--rule2); background: transparent; color: var(--green); font: 13px var(--mono); padding: 0 10px; }
#nr .trace { display: flex; align-items: center; gap: 10px; padding: 8px 12px; font: 13px/1 var(--mono); color: var(--muted); }
#nr .bar { flex: 1; height: 8px; background: #0b1410; border: 1px solid var(--rule2); position: relative; overflow: hidden; }
#nr .bar i { position: absolute; inset: 0 auto 0 0; background: var(--green); width: 100%; }
#nr .bar.low i { background: var(--red); }
#nr canvas { display: block; width: 100%; height: clamp(210px, 38vw, 300px); touch-action: manipulation; }
#nr .code { height: 150px; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 12px 10px 16px; border-top: 1px solid var(--rule); }
#nr .who { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; justify-content: center; text-align: center; }
#nr .who strong { font: 700 18px/1 var(--display); text-transform: uppercase; color: var(--green); }
#nr .who span { font: 13px/1.3 var(--mono); color: var(--muted); }
#nr .mirror .who strong { color: var(--red); }
#nr .op .who strong { color: var(--ice); }
#nr .arrows { display: flex; flex-wrap: nowrap; justify-content: center; gap: 5px; width: 100%; max-width: 410px; }
#nr .ar { flex: 0 1 40px; aspect-ratio: 1; border: 1px solid var(--rule2); display: grid; place-items: center; color: var(--muted); border-radius: 3px; background: #050a08; }
#nr .ar svg { width: 62%; height: 62%; fill: currentColor; }
#nr .ar.ok { color: #000; background: var(--green); border-color: var(--green); }
#nr .ar.cur { color: var(--text); border-color: var(--green); box-shadow: inset 0 0 0 1px var(--green); }
#nr .ar.hid { background: repeating-linear-gradient(45deg, #16241d 0 3px, #070d0a 3px 6px); }
#nr .mirror .ar:not(.ok) { color: var(--red); }
#nr .mirror .ar.cur { border-color: var(--red); box-shadow: inset 0 0 0 1px var(--red); }
#nr .mirror .ar.ok { background: var(--red); border-color: var(--red); }
#nr .bad .arrows { animation: nr-jolt 0.28s steps(1, end); }
@keyframes nr-jolt { 0% { transform: translateX(5px); } 30% { transform: translateX(-6px); } 60% { transform: translateX(3px); } 100% { transform: none; } }
#nr .forkpick { display: flex; gap: 8px; flex-wrap: nowrap; justify-content: center; }
#nr .forkpick span { display: flex; align-items: center; gap: 6px; border: 1px solid var(--rule2); padding: 8px 10px; font: 14px/1.15 var(--display); }
#nr .forkpick svg { width: 18px; height: 18px; fill: var(--green); }
#nr .forkpick .opt svg { fill: var(--ice); }
#nr .ov { position: absolute; inset: 0; z-index: 4; display: flex; align-items: center; justify-content: center; padding: 18px; background: rgba(0, 0, 0, 0.84); }
#nr .ov[hidden] { display: none; }
#nr .card { max-width: 460px; width: 100%; text-align: center; }
#nr .card h2 { margin: 0 0 8px; font: 700 clamp(30px, 7vw, 46px)/1.05 var(--display); text-transform: uppercase; color: var(--green); }
#nr .card h2.red { color: var(--red); }
#nr .card p { margin: 0 0 16px; color: var(--muted); }
#nr .btns { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
#nr .btn { min-height: 46px; padding: 0 18px; border: 1px solid var(--green); background: rgba(78, 240, 138, 0.12); background: color-mix(in srgb, var(--green) 12%, transparent); color: var(--green); font: 700 16px/1 var(--display); text-transform: uppercase; }
#nr .btn.alt { border-color: var(--rule2); background: transparent; color: var(--text); }
#nr .btn:hover { background: rgba(78, 240, 138, 0.22); background: color-mix(in srgb, var(--green) 22%, transparent); }
#nr .small { font: 13px/1.4 var(--mono); color: var(--muted); margin-top: 14px; }
#nr .sent { margin: 0 0 14px; padding: 10px; border: 1px solid var(--rule2); font: 14px/1.5 var(--mono); color: var(--green); }
#nr .sent[hidden] { display: none; }
#nr .link { padding: 0; border: 0; background: none; color: var(--green); font: inherit; text-decoration: underline; }
#nr .lb { margin-top: 26px; border-top: 1px solid var(--rule); padding-top: 14px; }
#nr .lb-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
#nr .lb h3 { margin: 0 auto 0 0; font: 700 20px/1.2 var(--display); text-transform: uppercase; color: var(--text); }
#nr .lb-head button { min-height: 40px; padding: 0 14px; border: 1px solid var(--rule2); background: transparent; color: var(--muted); font: 13px var(--mono); text-transform: uppercase; letter-spacing: 0.08em; }
#nr .lb-head button[aria-pressed="true"] { border-color: var(--green); color: var(--green); }
#nr .lb p { margin: 12px 0; color: var(--muted); }
#nr .lb ol { list-style: none; margin: 12px 0 0; padding: 0; }
#nr .lb li { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 2px 10px; align-items: baseline; padding: 9px 8px; border-bottom: 1px solid var(--rule); }
#nr .lb li.you { background: color-mix(in srgb, var(--green) 9%, transparent); }
#nr .lb li.gap { border-top: 1px dashed var(--rule2); }
#nr .lb li i { font: normal 14px var(--mono); color: var(--muted); }
#nr .lb li:first-child i { color: var(--green); }
#nr .lb li b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); font-weight: 600; }
#nr .lb li strong { font: 700 18px/1 var(--display); font-variant-numeric: tabular-nums; color: var(--green); }
#nr .lb li span { grid-column: 2 / -1; font: 13px/1.3 var(--mono); color: var(--muted); }
#nr .endstats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0 0 14px; }
#nr .endstats div { border: 1px solid var(--rule); padding: 8px 4px; }
#nr .endstats b { display: block; font: 700 24px/1 var(--display); color: var(--text); }
#nr .endstats span { font: 13px/1.3 var(--mono); color: var(--muted); }
#nr .pad { display: none; grid-template-columns: repeat(3, 68px); grid-template-rows: repeat(3, 68px); gap: 10px; justify-content: center; margin: 20px auto 4px; touch-action: none; overscroll-behavior: contain; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
@media (hover: none), (pointer: coarse), (max-width: 760px) { #nr .pad { display: grid; } }
#nr .pad button { border: 1px solid var(--rule2); background: rgba(78, 240, 138, 0.05); background: color-mix(in srgb, var(--green) 5%, transparent); color: var(--green); border-radius: 12px; display: grid; place-items: center; touch-action: none; -webkit-tap-highlight-color: transparent; }
#nr .pad button svg { width: 30px; height: 30px; fill: currentColor; }
#nr .pad button.on { background: rgba(78, 240, 138, 0.28); background: color-mix(in srgb, var(--green) 28%, transparent); border-color: var(--green); }
#nr .pad .u { grid-area: 1/2; } #nr .pad .l { grid-area: 2/1; } #nr .pad .c { grid-area: 2/2; font: 13px var(--mono); color: var(--muted); } #nr .pad .r { grid-area: 2/3; } #nr .pad .d { grid-area: 3/2; }
#nr .keys { margin: 14px 0 0; font: 13px/1.5 var(--mono); color: var(--muted); text-align: center; }
@media (hover: none), (pointer: coarse) { #nr .keys { display: none; } }
#nr .how { margin-top: 26px; border-top: 1px solid var(--rule); }
#nr .how summary { padding: 14px 0; font: 600 17px/1.3 var(--display); cursor: pointer; color: var(--text); }
#nr .how summary::marker { color: var(--green); }
#nr .how ol { margin: 0 0 20px; padding-left: 20px; color: var(--muted); }
#nr .how ol li { margin-bottom: 6px; }
#nr .how ol b { color: var(--text); font-weight: 600; }
#nr .types { list-style: none; margin: 0 0 12px; padding: 0; border-top: 1px solid var(--rule); }
#nr .types li { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--rule); font-size: 15px; color: var(--muted); }
#nr .types li b { display: block; color: var(--text); font: 700 15px/1.2 var(--display); text-transform: uppercase; }
#nr .types i { width: 14px; height: 14px; margin-top: 4px; border: 2px solid var(--green); }
#nr .types .t-mirror { border-color: var(--red); } #nr .types .t-op { border-color: var(--ice); } #nr .types .t-core { transform: rotate(45deg); background: var(--green); }
#nr .types .t-blackout { background: repeating-linear-gradient(45deg, var(--green) 0 2px, transparent 2px 4px); }
#nr .types .t-drift { border-style: dashed; }
@media (prefers-reduced-motion: reduce) { #nr .bad .arrows { animation: none; } }
`;

box.innerHTML = `<style>${css}</style>
<section id="nr" aria-label="Null Route">
  <div class="game">
    <div class="stats">
      <span><b id="nr-sNodes">0</b>nodes</span>
      <span><b id="nr-sOps">0</b>operators</span>
      <span><b id="nr-sSlips">0</b>slips</span>
      <span><b id="nr-sTime">0:00</b>time</span>
      <button class="pause" id="nr-pauseBtn" type="button" aria-label="Pause">II</button>
    </div>
    <div class="trace"><span>Trace</span><div class="bar" id="nr-bar"><i id="nr-barFill"></i></div><span id="nr-traceNum">100</span></div>
    <canvas id="nr-cv" aria-label="The network route, with the packet and the nodes ahead"></canvas>
    <div class="code" id="nr-code" aria-live="polite">
      <div class="who"><strong id="nr-nName">Standby</strong><span id="nr-nTip">Start a run to open the route.</span></div>
      <div class="arrows" id="nr-arrows"></div>
    </div>
    <div class="ov" id="nr-ovTitle">
      <div class="card">
        <h2>Null Route</h2>
        <p>Ride the route. Key each node's arrow code before the trace finds you. No one left behind.</p>
        <div class="btns"><button class="btn" id="nr-dailyBtn" type="button">Daily run</button><button class="btn alt" id="nr-practiceBtn" type="button">Practice</button></div>
        <div class="small" id="nr-bestLine">The daily run is the same route for everyone today.</div>
      </div>
    </div>
    <div class="ov" id="nr-ovPause" hidden>
      <div class="card"><h2>Paused</h2><p>The trace is holding.</p><div class="btns"><button class="btn" id="nr-resumeBtn" type="button">Resume</button><button class="btn alt" id="nr-quitBtn" type="button">Quit run</button></div></div>
    </div>
    <div class="ov" id="nr-ovEnd" hidden>
      <div class="card">
        <h2 id="nr-endTitle">Uplink clear</h2>
        <p id="nr-endSub">Every node down.</p>
        <div class="endstats">
          <div><b id="nr-eScore">0</b><span>score</span></div>
          <div><b id="nr-eNodes">0</b><span>nodes</span></div>
          <div><b id="nr-eOps">0</b><span>operators</span></div>
          <div><b id="nr-eTime">0:00</b><span>time</span></div>
        </div>
        <div class="sent" id="nr-eSent" aria-live="polite" hidden></div>
        <div class="btns"><button class="btn" id="nr-againBtn" type="button">Run again</button><button class="btn alt" id="nr-menuBtn" type="button">Menu</button></div>
        <div class="small" id="nr-eBest"></div>
      </div>
    </div>
  </div>
  <div class="pad" id="nr-pad" aria-label="Arrow pad">
    <button class="u" data-d="U" type="button" aria-label="Up">${arrow(0)}</button>
    <button class="l" data-d="L" type="button" aria-label="Left">${arrow(270)}</button>
    <button class="c" data-a="1" type="button" aria-label="Start or pause">START</button>
    <button class="r" data-d="R" type="button" aria-label="Right">${arrow(90)}</button>
    <button class="d" data-d="D" type="button" aria-label="Down">${arrow(180)}</button>
  </div>
  <p class="keys">Arrow keys or W A S D to key codes · Space or Enter to start · Esc or P to pause</p>
  <section class="lb" aria-labelledby="nr-lbTitle">
    <div class="lb-head"><h3 id="nr-lbTitle">Leaderboard</h3><button id="nr-lbToday" type="button" aria-pressed="true">Today</button><button id="nr-lbEver" type="button" aria-pressed="false">All time</button></div>
    <div id="nr-lbBody" aria-live="polite"></div>
  </section>
  <details class="how">
    <summary>How a run works</summary>
    <ol>
      <li>The packet moves on its own and <b>locks at each node</b>.</li>
      <li>Key the node's <b>arrow code</b>. A wrong press clears the row and feeds the trace.</li>
      <li>The <b>trace bar drains</b> while you sit at a node. Clean codes win some back.</li>
      <li>At a fork, <b>up</b> takes the short route and <b>down</b> goes past a stranded operator.</li>
      <li>Break the <b>core</b> to clear the run.</li>
      <li>Logged in with Discord, your <b>daily runs</b> go on the leaderboard by themselves. Practice runs stay on this device.</li>
    </ol>
    <ul class="types">
      <li><i></i><div><b>Gate</b>The code stays on screen.</div></li>
      <li><i class="t-blackout"></i><div><b>Blackout</b>The code shows for a few seconds, then hides. The trace holds while you memorise, and your first press hides it early.</div></li>
      <li><i class="t-mirror"></i><div><b>Mirror</b>Arrows are drawn flipped. Press the opposite.</div></li>
      <li><i class="t-drift"></i><div><b>Drift</b>The rest of the code slides along every few seconds.</div></li>
      <li><i class="t-op"></i><div><b>Operator</b>One extra arrow. Pull them out.</div></li>
      <li><i class="t-core"></i><div><b>Core</b>The last lock, in two halves.</div></li>
    </ul>
  </details>
</section>`;

const $ = (id) => document.getElementById("nr-" + id);
const cv = $("cv"), cx = cv.getContext("2d");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ICE = "#7fd8ff", MUT = "#8e9b96";
// Green and red come from the page, so the map follows the board when it's set to a faction's colours.
let GREEN = "#4ef08a", RED = "#ff4d5e", RGB = "78,240,138";
const tint = (a) => `rgba(${RGB},${a})`;
function readColours() {
  const nr = document.getElementById("nr");
  if (!nr) return;
  const css = getComputedStyle(nr);
  GREEN = css.getPropertyValue("--green").trim() || GREEN;
  RED = css.getPropertyValue("--red").trim() || RED;
  const [r, g, b] = (GREEN.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)?.slice(1) ?? ["4e", "f0", "8a"]).map((h) => parseInt(h, 16));
  RGB = `${r},${g},${b}`;
}
const OPP = { U: "D", D: "U", L: "R", R: "L" };
const ROT = { U: 0, R: 90, D: 180, L: 270 };
const KEYS = { ArrowUp: "U", KeyW: "U", ArrowDown: "D", KeyS: "D", ArrowLeft: "L", KeyA: "L", ArrowRight: "R", KeyD: "R" };
const TYPES = {
  start: { name: "Uplink", tip: "" },
  gate: { name: "Gate", tip: "Key the code." },
  blackout: { name: "Blackout", tip: "Memorise it. It goes dark." },
  mirror: { name: "Mirror", tip: "Drawn flipped. Press the opposite." },
  drift: { name: "Drift", tip: "The code slides. Keep moving." },
  op: { name: "Operator", tip: "Stranded operator. Pull them out." },
  core: { name: "Core", tip: "Last lock. Two halves." },
};
const arrowSvg = (d) => `<svg viewBox="0 0 24 24" style="transform:rotate(${ROT[d]}deg)" aria-hidden="true"><path d="M12 4 20 14h-5v6H9v-6H4z"/></svg>`;

// Seeded random numbers, so the daily route is the same for everyone.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function today() {
  const d = new Date();
  return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, label: `${d.getMonth() + 1}/${d.getDate()}` };
}
function mkCode(n, r) {
  const out = [];
  while (out.length < n) {
    const d = "URDL"[Math.floor(r() * 4)];
    if (out.length >= 2 && out[out.length - 1] === d && out[out.length - 2] === d) continue;
    out.push(d);
  }
  return out;
}

// The route: a main line of nodes, two forks (short way up, operator way down) and a core at the end.
function build(seed) {
  const r = rng(seed);
  const nodes = [];
  const add = (col, lane, type, depth) => { const n = { id: nodes.length, col, lane, type, depth, next: [] }; nodes.push(n); return n; };
  const pick = (d) => {
    const w = [["gate", 3], ["blackout", d >= 2 ? 1.3 : 0], ["mirror", d >= 3 ? 1.2 : 0], ["drift", d >= 4 ? 1.1 : 0]];
    let t = w.reduce((s, x) => s + x[1], 0) * r();
    for (const [k, v] of w) if ((t -= v) < 0) return k;
    return "gate";
  };
  const f1 = 2 + Math.floor(r() * 2), f2 = f1 + 4 + Math.floor(r() * 2);
  let cur = add(0, 0, "start", 0), col = 0, depth = 0;
  while (depth < 11) {
    depth++;
    if (depth === f1 || depth === f2) {
      const a = add(col + 1.5, -1, pick(depth), depth);
      const b1 = add(col + 1, 1, "op", depth);
      const b2 = add(col + 2, 1, pick(depth + 1), depth + 1);
      const m = add(col + 3, 0, pick(depth + 1), depth + 1);
      cur.next = [a.id, b1.id]; cur.fork = true;
      a.next = [m.id]; b1.next = [b2.id]; b2.next = [m.id];
      a.branch = "short"; b1.branch = b2.branch = "long";
      col += 3; depth++; cur = m;
    } else {
      const n = add(col + 1, 0, pick(depth), depth);
      cur.next = [n.id]; cur = n; col++;
    }
  }
  const core = add(col + 1, 0, "core", depth + 1);
  cur.next = [core.id];
  for (const n of nodes) {
    if (n.type === "start") continue;
    if (n.type === "core") { n.code = mkCode(6, r); n.code2 = mkCode(6, r); }
    else n.code = mkCode(Math.min(9, 4 + Math.floor(n.depth / 2)) + (n.type === "op" ? 1 : 0), r);
  }
  return nodes;
}

const DEMO = { nodes: build(20261218), cam: 0, demo: true };
let G = null;
let paused = false;

function load() { try { return JSON.parse(localStorage.getItem("null-route-best")) || {}; } catch { return {}; } }
function save(b) { try { localStorage.setItem("null-route-best", JSON.stringify(b)); } catch { /* storage blocked */ } }
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function showBest() {
  const b = load(), t = today();
  const d = b["daily-" + t.key], p = b.practice;
  $("bestLine").textContent = d ? `Today's best: ${d.score} points. ${p ? "Practice best: " + p.score + "." : ""}` : p ? `Practice best: ${p.score} points. The daily run is the same route for everyone today.` : "The daily run is the same route for everyone today.";
}

function overlay(id) {
  for (const o of ["ovTitle", "ovPause", "ovEnd"]) $(o).hidden = o !== id;
  $("pad").querySelector(".c").textContent = id ? "START" : "PAUSE";
  const first = id && $(id).querySelector(".btn");
  if (first && matchMedia("(hover:hover)").matches) first.focus({ preventScroll: true });
}

function newRun(mode) {
  const t = today();
  const seed = mode === "daily" ? hash("null-route-" + t.key) : (Math.random() * 2 ** 32) >>> 0;
  G = { mode, day: t, nodes: build(seed), at: 0, phase: "move", from: 0, to: 0, t: 0, trace: 100, slips: 0, nodeSlips: 0, ops: 0, left: 0, breached: 0, time: 0, idx: 0, shown: true, showT: 0, driftT: 0, half: 1, code: [], cam: 0, flash: 0 };
  G.nodes[0].seen = true;
  paused = false;
  overlay(null);
  goTo(G.nodes[0].next[0]);
}

function goTo(id) {
  G.from = G.at; G.to = id; G.t = 0; G.phase = "move";
  render();
}

function arrive() {
  G.at = G.to;
  const n = G.nodes[G.at];
  n.seen = true;
  G.code = n.code.slice(); G.idx = 0; G.nodeSlips = 0; G.half = 1;
  G.shown = true; G.showT = n.type === "blackout" ? 1.5 + 0.45 * n.code.length : 0;
  G.driftT = 2.4;
  G.phase = "code";
  render();
}

function input(d) {
  if (!G || paused || G.phase === "end") return;
  if (G.phase === "fork") {
    const n = G.nodes[G.at];
    if (d !== "U" && d !== "D") return;
    const pickId = d === "U" ? n.next[0] : n.next[1];
    const other = G.nodes[d === "U" ? n.next[1] : n.next[0]];
    // Mark the branch not taken.
    for (const x of G.nodes) if (x.branch && x.branch === other.branch && Math.abs(x.col - other.col) < 2.5 && x.col >= n.col) x.skip = true;
    if (d === "U") G.left++;
    goTo(pickId);
    return;
  }
  if (G.phase !== "code") return;
  const n = G.nodes[G.at];
  if (d === G.code[G.idx]) {
    G.idx++;
    if (n.type === "blackout" && G.shown) { G.shown = false; G.showT = 0; }
    if (G.idx >= G.code.length) {
      if (n.type === "core" && G.half === 1) { G.half = 2; G.code = n.code2.slice(); G.idx = 0; }
      else return clearNode(n);
    }
  } else {
    G.slips++; G.nodeSlips++; G.trace = Math.max(0, G.trace - 6); G.idx = 0; G.flash = 1;
    if (n.type === "blackout") { G.shown = true; G.showT = 1.5 + 0.2 * G.code.length; }
    const box = $("code");
    box.classList.remove("bad"); void box.offsetWidth; box.classList.add("bad");
    if (G.trace <= 0) return end(false);
  }
  render();
}

function clearNode(n) {
  n.done = true;
  G.breached++;
  if (n.type === "op") G.ops++;
  G.trace = Math.min(100, G.trace + (G.nodeSlips ? 6 : 12));
  if (n.type === "core") return end(true);
  if (n.fork) { G.phase = "fork"; render(); return; }
  goTo(n.next[0]);
}

function end(win) {
  G.phase = "end";
  G.win = win;
  const score = Math.max(0, Math.round(G.breached * 100 + G.ops * 250 + (win ? G.trace * 5 : 0) - G.slips * 25));
  const b = load(), key = G.mode === "daily" ? "daily-" + G.day.key : "practice";
  const prev = b[key];
  const isBest = !prev || score > prev.score;
  if (isBest) { b[key] = { score }; save(b); }
  $("endTitle").textContent = win ? "Uplink clear" : "Traced";
  $("endTitle").className = win ? "" : "red";
  $("endSub").textContent = win ? (G.left ? `Core down. ${G.left} operator${G.left > 1 ? "s" : ""} left behind.` : "Core down. No one left behind.") : "The trace found you. The route stays open for another try.";
  $("eScore").textContent = score;
  $("eNodes").textContent = G.breached;
  $("eOps").textContent = G.ops;
  $("eTime").textContent = fmt(G.time);
  const counts = G.mode === "daily" && score > 0;
  $("eSent").hidden = !counts;
  if (counts) {
    waiting([...waiting(), { day: G.day.key, run: { nodes: G.breached, ops: G.ops, left: G.left, slips: G.slips, win, trace: win ? G.trace : 0, time: G.time } }]);
    sync();
  }
  $("eBest").textContent = isBest ? (prev ? `New best. Previous: ${prev.score}.` : "First score saved on this device.") : `Best: ${prev.score}.`;
  render();
  overlay("ovEnd");
}

function setPause(p) {
  if (!G || G.phase === "end") return;
  paused = p;
  overlay(p ? "ovPause" : null);
}

// The code panel under the route.
function render() {
  const box = $("code"), n = G && G.nodes[G.at];
  box.classList.remove("mirror", "op");
  if (!G) return;
  if (G.phase === "move") {
    const t = G.nodes[G.to];
    $("nName").textContent = "Routing";
    $("nTip").textContent = `Next: ${TYPES[t.type].name}`;
    $("arrows").innerHTML = "";
    return;
  }
  if (G.phase === "fork") {
    $("nName").textContent = "Fork";
    $("nTip").textContent = "Pick a route.";
    $("arrows").innerHTML = `<div class="forkpick"><span>${arrowSvg("U")}Short route</span><span class="opt">${arrowSvg("D")}Operator route</span></div>`;
    return;
  }
  if (G.phase === "end") return;
  if (n.type === "mirror") box.classList.add("mirror");
  if (n.type === "op") box.classList.add("op");
  $("nName").textContent = TYPES[n.type].name + (n.type === "core" ? ` ${G.half}/2` : "");
  $("nTip").textContent = n.type === "blackout" ? (G.shown && G.showT > 0 ? `Goes dark in ${Math.ceil(G.showT)}. Your first press hides it.` : "Key it from memory.") : TYPES[n.type].tip;
  $("arrows").innerHTML = G.code.map((d, i) => {
    const hid = n.type === "blackout" && !G.shown && i >= G.idx;
    const show = n.type === "mirror" ? OPP[d] : d;
    const cls = i < G.idx ? " ok" : i === G.idx ? " cur" : "";
    return `<span class="ar${cls}${hid ? " hid" : ""}">${hid ? "" : arrowSvg(show)}</span>`;
  }).join("");
}

// Drawing the route.
let W = 0, H = 0, DPR = 1, SX = 120, SY = 70;
function fit() {
  const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(2, devicePixelRatio || 1);
  if (w !== W || h !== H || d !== DPR) { W = w; H = h; DPR = d; cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  SX = Math.max(86, Math.min(150, W / 4.3)); SY = H * 0.27;
}
const P = (n) => ({ x: n.col * SX, y: n.lane * SY });
function pts(a, b) {
  const A = P(a), B = P(b);
  if (A.y === B.y) return [A, B];
  return [A, { x: A.x + (B.x - A.x) * (a.lane === 0 ? 0.35 : 0.65), y: a.lane === 0 ? B.y : A.y }, B];
}
function along(p, t) {
  let len = 0; const seg = [];
  for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); seg.push(l); len += l; }
  let d = len * t;
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) { const k = seg[i] ? Math.min(1, d / seg[i]) : 1; return { x: p[i].x + (p[i + 1].x - p[i].x) * k, y: p[i].y + (p[i + 1].y - p[i].y) * k, i }; }
    d -= seg[i];
  }
  return p[p.length - 1];
}
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
function packet() {
  if (!G) return null;
  if (G.phase === "move") return along(pts(G.nodes[G.from], G.nodes[G.to]), ease(G.t));
  return P(G.nodes[G.at]);
}

function line(p, ox, oy) { cx.beginPath(); cx.moveTo(ox + p[0].x, oy + p[0].y); for (let i = 1; i < p.length; i++) cx.lineTo(ox + p[i].x, oy + p[i].y); cx.stroke(); }

function draw(now) {
  readColours();
  fit();
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.clearRect(0, 0, W, H);
  const V = G || DEMO;
  const ox = W * 0.36 - V.cam, oy = H / 2;

  // Grid that slides with the route.
  cx.strokeStyle = tint(0.06); cx.lineWidth = 1;
  cx.beginPath();
  for (let x = ((ox % 40) + 40) % 40; x < W; x += 40) { cx.moveTo(x + 0.5, 0); cx.lineTo(x + 0.5, H); }
  for (let y = ((oy % 40) + 40) % 40; y < H; y += 40) { cx.moveTo(0, y + 0.5); cx.lineTo(W, y + 0.5); }
  cx.stroke();

  const N = V.nodes;
  // Links.
  for (const n of N) for (const id of n.next) {
    const m = N[id], p = pts(n, m);
    if (ox + p[0].x > W + 60 || ox + p[p.length - 1].x < -60) continue;
    const lit = n.seen && m.seen;
    cx.setLineDash(lit ? [] : [4, 6]);
    cx.lineWidth = lit ? 2.5 : 1.5;
    cx.strokeStyle = n.skip || m.skip ? "rgba(142,155,150,.14)" : lit ? GREEN : tint(0.3);
    line(p, ox, oy);
  }
  cx.setLineDash([]);
  // The link the packet is on, lit up to the packet.
  if (G && G.phase === "move") {
    const p = pts(G.nodes[G.from], G.nodes[G.to]), q = along(p, ease(G.t));
    cx.strokeStyle = GREEN; cx.lineWidth = 2.5;
    line([...p.slice(0, q.i + 1), q], ox, oy);
  }

  // Nodes.
  cx.font = "12px 'Share Tech Mono', monospace";
  cx.textAlign = "center";
  for (const n of N) {
    const p = P(n), x = ox + p.x, y = oy + p.y;
    if (x < -50 || x > W + 50) continue;
    const col = n.skip ? "rgba(142,155,150,.35)" : n.type === "mirror" ? RED : n.type === "op" ? ICE : GREEN;
    const s = n.type === "core" ? 13 : n.type === "start" ? 7 : 10;
    cx.save(); cx.translate(x, y);
    if (n.type === "core") cx.rotate(Math.PI / 4);
    cx.fillStyle = "#000"; cx.fillRect(-s, -s, s * 2, s * 2);
    cx.strokeStyle = col; cx.lineWidth = 2;
    if (n.type === "drift") cx.setLineDash([4, 3]);
    cx.strokeRect(-s, -s, s * 2, s * 2);
    cx.setLineDash([]);
    if (n.done || n.type === "start") { cx.fillStyle = col; cx.fillRect(-s + 3, -s + 3, s * 2 - 6, s * 2 - 6); }
    else if (n.type === "blackout") { cx.fillStyle = tint(0.35); for (let k = -s + 3; k < s - 2; k += 4) cx.fillRect(-s + 3, k, s * 2 - 6, 1.5); }
    cx.restore();
    if (n.type === "op" && !n.done) {
      cx.fillStyle = n.skip ? "rgba(142,155,150,.5)" : ICE;
      cx.beginPath(); cx.arc(x, y - 3, 3, 0, Math.PI * 2); cx.fill();
      cx.beginPath(); cx.arc(x, y + 6, 5, Math.PI, 0); cx.fill();
    }
    // Brackets round the node the packet is locked on.
    if (G && G.at === n.id && (G.phase === "code" || G.phase === "fork")) {
      const k = s + 7 + (reduce ? 0 : Math.sin(now / 160) * 2);
      cx.strokeStyle = col; cx.lineWidth = 2; cx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { cx.moveTo(x + sx * k, y + sy * (k - 6)); cx.lineTo(x + sx * k, y + sy * k); cx.lineTo(x + sx * (k - 6), y + sy * k); }
      cx.stroke();
    }
    if (n.type !== "start") {
      cx.fillStyle = n.skip ? "rgba(142,155,150,.35)" : MUT;
      cx.fillText(TYPES[n.type].name, x, y + (n.lane < 0 ? -s - 12 : s + 20));
    }
  }

  // Fork hints.
  if (G && G.phase === "fork") {
    const n = N[G.at];
    for (const [i, label, c, d] of [[0, "Short", GREEN, -1], [1, "Operator", ICE, 1]]) {
      const m = N[n.next[i]], p = P(m), x = ox + (P(n).x + p.x) / 2, y = oy + p.y;
      cx.fillStyle = c;
      cx.beginPath(); cx.moveTo(x - 26, y + d * 6); cx.lineTo(x - 19, y - d * 4); cx.lineTo(x - 33, y - d * 4); cx.closePath(); cx.fill();
      cx.textAlign = "left"; cx.fillText(label, x - 14, y + 4); cx.textAlign = "center";
    }
  }

  // The packet.
  const pk = packet();
  if (pk) {
    const x = ox + pk.x, y = oy + pk.y;
    cx.save(); cx.translate(x, y); cx.rotate(Math.PI / 4);
    cx.shadowColor = GREEN; cx.shadowBlur = 14;
    cx.fillStyle = "#eafff2"; cx.fillRect(-5, -5, 10, 10);
    cx.restore();
  }

  // Low trace: red edges. Wrong press: red flash and, with motion on, a torn image.
  if (G && G.trace < 30) {
    const a = (30 - G.trace) / 30 * 0.35;
    const g = cx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, `rgba(255,77,94,${a})`); g.addColorStop(0.15, "rgba(255,77,94,0)"); g.addColorStop(0.85, "rgba(255,77,94,0)"); g.addColorStop(1, `rgba(255,77,94,${a})`);
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  }
  if (G && G.flash > 0) {
    if (!reduce) for (let k = 0; k < 5; k++) {
      const y = Math.random() * H, h = 4 + Math.random() * 14, dx = (Math.random() - 0.5) * 30 * G.flash;
      cx.drawImage(cv, 0, Math.round(y * DPR), cv.width, Math.round(h * DPR), dx, y, W, h);
    }
    cx.fillStyle = `rgba(255,77,94,${0.22 * G.flash})`; cx.fillRect(0, 0, W, H);
  }
}

function update(dt) {
  if (!G) { DEMO.cam += dt * 30; if (DEMO.cam > 15 * SX) DEMO.cam = 0; return; }
  if (G.flash > 0) G.flash = Math.max(0, G.flash - dt * 3);
  const pk = packet();
  if (pk) G.cam += (pk.x - G.cam) * Math.min(1, dt * 5);
  if (paused || G.phase === "end") return;
  G.time += dt;
  if (G.phase === "move") {
    G.t += dt / 0.5;
    if (G.t >= 1) arrive();
    return;
  }
  const n = G.nodes[G.at];
  // The trace holds while a Blackout code is still showing, so memorising costs nothing.
  const memorising = G.phase === "code" && n.type === "blackout" && G.shown && G.showT > 0;
  if (!memorising) G.trace -= dt * (2.5 + 0.3 * n.depth);
  if (G.phase === "code") {
    if (memorising) {
      const before = Math.ceil(G.showT);
      G.showT -= dt;
      if (G.showT <= 0) { G.shown = false; render(); }
      else if (Math.ceil(G.showT) !== before) render();
    }
    if (n.type === "drift") {
      G.driftT -= dt;
      if (G.driftT <= 0) {
        G.driftT = 2.4;
        const rest = G.code.slice(G.idx);
        if (rest.length > 1) { rest.unshift(rest.pop()); G.code = G.code.slice(0, G.idx).concat(rest); G.flash = Math.max(G.flash, 0.25); render(); }
      }
    }
  }
  if (G.trace <= 0) { G.trace = 0; end(false); }
}

let shown = {};
function hud() {
  const v = G ? { n: G.breached, o: G.ops, s: G.slips, t: fmt(G.time), tr: Math.max(0, Math.round(G.trace)) } : { n: 0, o: 0, s: 0, t: "0:00", tr: 100 };
  if (v.n !== shown.n) $("sNodes").textContent = v.n;
  if (v.o !== shown.o) $("sOps").textContent = v.o;
  if (v.s !== shown.s) $("sSlips").textContent = v.s;
  if (v.t !== shown.t) $("sTime").textContent = v.t;
  if (v.tr !== shown.tr) { $("traceNum").textContent = v.tr; $("barFill").style.width = v.tr + "%"; $("bar").classList.toggle("low", v.tr < 30); }
  shown = v;
}

let last = performance.now(), live = false, raf = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw(now);
  hud();
  raf = live ? requestAnimationFrame(frame) : 0;
}

// Controls: keyboard.
function primary() {
  for (const o of ["ovTitle", "ovPause", "ovEnd"]) if (!$(o).hidden) { $(o).querySelector(".btn").click(); return true; }
  return false;
}
addEventListener("keydown", (e) => {
  if (!live || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  const running = G && !paused && G.phase !== "end";
  const d = running ? KEYS[e.code] : undefined;
  const onBtn = document.activeElement instanceof HTMLButtonElement || document.activeElement instanceof HTMLAnchorElement;
  if (d || (e.code === "Space" && !onBtn)) e.preventDefault();
  if (e.repeat) return;
  if (d) { input(d); return; }
  if ((e.code === "Space" || e.code === "Enter") && !onBtn) { if (primary()) e.preventDefault(); return; }
  if (e.code === "Escape" || e.code === "KeyP") setPause(!paused);
});

// Controls: the on-screen pad reacts on touch-down, not on release.
for (const b of $("pad").querySelectorAll("button")) {
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    b.classList.add("on");
    setTimeout(() => b.classList.remove("on"), 120);
    if (b.dataset.d) input(b.dataset.d);
    else if (!primary()) setPause(true);
  });
  b.addEventListener("click", (e) => { if (e.detail === 0) { if (b.dataset.d) input(b.dataset.d); else if (!primary()) setPause(true); } });
}

$("dailyBtn").addEventListener("click", () => newRun("daily"));
$("practiceBtn").addEventListener("click", () => newRun("practice"));
$("resumeBtn").addEventListener("click", () => setPause(false));
$("quitBtn").addEventListener("click", () => { G = null; paused = false; $("nName").textContent = "Standby"; $("nTip").textContent = "Start a run to open the route."; $("arrows").innerHTML = ""; showBest(); overlay("ovTitle"); });
$("againBtn").addEventListener("click", () => newRun(G ? G.mode : "daily"));
$("menuBtn").addEventListener("click", () => $("quitBtn").click());
$("pauseBtn").addEventListener("click", () => setPause(!paused));

// ---- the leaderboard ----
// Daily runs go to Core Systems by themselves, with the site's Discord login (personnel/connect.js). It works out the
// score and says who's on the board; only members get an answer, so the names aren't on the public site. A run
// played signed out, or that couldn't be sent, waits on this device and goes next time, for two days.
const WAIT = "null-route-send";
function waiting(list) {
  if (list) try { localStorage.setItem(WAIT, JSON.stringify(list.slice(-20))); } catch { /* storage blocked */ }
  try { return (JSON.parse(localStorage.getItem(WAIT)) || []).filter((x) => x?.run && Date.now() - Date.parse(x.day + "T00:00") < 2 * 86400000); } catch { return []; }
}
const lb = { data: null, at: 0, tab: "today", error: "", busy: false, again: false };
let pw = null;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
const LOGIN = '<button class="link" type="button" data-login>Log in with Discord</button>';
function sentLine(html) { $("eSent").innerHTML = html; }
function drawBoard() {
  for (const [id, tab] of [["lbToday", "today"], ["lbEver", "ever"]]) $(id).setAttribute("aria-pressed", String(lb.tab === tab));
  const body = $("lbBody"), n = waiting().length;
  if (pw && !pw.session()) { body.innerHTML = `<p>${LOGIN} to see the leaderboard and be on it.${n ? ` Your last ${n > 1 ? `${n} daily runs` : "daily run"} will go up when you do.` : ""}</p>`; return; }
  if (!lb.data) { body.innerHTML = lb.error ? `<p>${esc(lb.error)} <button class="link" type="button" data-retry>Try again</button></p>` : "<p>Loading…</p>"; return; }
  const b = lb.data[lb.tab];
  const day = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const row = (r, gap) => `<li class="${r.you ? "you" : ""}${gap ? " gap" : ""}"><i>${r.place}</i><b>${esc(r.name)}${r.you ? " (you)" : ""}</b><strong>${r.score}</strong><span>${r.win ? "Clear" : "Traced"} · ${r.nodes} nodes · ${r.ops} operator${r.ops === 1 ? "" : "s"} · ${fmt(r.time)}${r.day ? ` · ${day(r.day)}` : ""}</span></li>`;
  body.innerHTML = (b.top.length ? `<ol>${b.top.map((r) => row(r)).join("")}${b.you ? row(b.you, true) : ""}</ol>` : `<p>${lb.tab === "today" ? "No runs yet today. Yours could be first." : "No runs yet."}</p>`)
    + (lb.error ? `<p>${esc(lb.error)} <button class="link" type="button" data-retry>Try again</button></p>` : "");
}
// send what's waiting, then show the board; one at a time, and once more if a run ended meanwhile
async function sync() {
  if (lb.busy) { lb.again = true; return; }
  lb.busy = true; lb.again = false; lb.error = "";
  const today0 = today().key;
  try {
    pw ??= await import("../personnel/connect.js");
    if (!pw.session()) { sentLine(`${LOGIN} to put this run on the leaderboard.`); return; }
    if (waiting().length) sentLine("Sending to the leaderboard…");
    let refused = "", answer = null;
    for (const x of waiting()) {
      try { const r = await pw.ask("game.score", { day: x.day, run: x.run }); if (x.day === today0) answer = r; }
      catch (e) { if (e.status !== 400) throw e; refused = e.message; } // never going to count: drop it
      const left = waiting(), i = left.findIndex((y) => JSON.stringify(y) === JSON.stringify(x));
      if (i >= 0) { left.splice(i, 1); waiting(left); }
    }
    const got = answer ?? (await pw.ask("game.board", { day: today0 }));
    if (!got.today) throw new Error("Core Systems needs an update before the leaderboard works.");
    lb.data = got; lb.at = Date.now();
    const you = got.today.top.find((r) => r.you) ?? got.today.you;
    sentLine(refused ? esc(refused) : you ? `You're ${nth(you.place)} of ${got.today.players} on today's leaderboard, with your best of ${you.score}.` : "Sent to the leaderboard.");
  } catch (e) {
    if (e.status === 401) sentLine(`${LOGIN} to put this run on the leaderboard.`);
    else { lb.error = e.message || "The leaderboard didn't answer."; sentLine(`Not on the leaderboard yet: ${esc(lb.error)}${waiting().length && e.status !== 403 ? " It's saved here and goes up next time." : ""}`); }
  } finally {
    lb.busy = false; drawBoard();
    if (lb.again) sync();
  }
}
$("lbToday").addEventListener("click", () => { lb.tab = "today"; drawBoard(); });
$("lbEver").addEventListener("click", () => { lb.tab = "ever"; drawBoard(); });
document.getElementById("nr").addEventListener("click", (e) => {
  if (e.target.closest("[data-login]")) pw?.login();
  if (e.target.closest("[data-retry]")) { lb.error = ""; if (!lb.data) drawBoard(); sync(); }
});
addEventListener("storage", (e) => { if (e.key === "pw-session" && live) { lb.data = null; sync(); } }); // signed in or out in another tab
document.addEventListener("visibilitychange", () => { if (document.hidden && G && G.phase !== "end") setPause(true); });

// The board calls these when the tab opens and closes. Leaving the tab pauses a run.
window.NullRoute = {
  show() { if (live) return; live = true; last = performance.now(); raf = requestAnimationFrame(frame); if (Date.now() - lb.at > 60000) { drawBoard(); sync(); } },
  hide() { if (!live) return; live = false; cancelAnimationFrame(raf); raf = 0; if (G && G.phase !== "end") setPause(true); },
};

showBest();
})();
