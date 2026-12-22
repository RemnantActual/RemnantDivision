// The front-lines war: the rules, with no I/O. The same file runs in the page (window.FrontWar) and
// in scripts/tick.js (require), so both always agree on what a move does.
//
// The war is a list of moves, oldest first. replay(moves, now) plays them all from the last "start"
// and runs the clock to now, so the saved state can always be rebuilt from the log.
// A move is [type, time, data]. time is when GitHub received it (the comment's created_at), never a
// time the sender claims. Moves that break the rules are skipped and listed in state.rejected.
//
//   ["start", t, { level?, fronts?, sample? }]       a new war; the board starts empty
//   ["end", t]  ["pause", t]  ["resume", t]
//   ["earn", t, { kind: "checkin"|"order"|"chat", count? }]   player activity, from CCN
//   ["earn", t, { kind: "buy", n, by? }]              troops a player bought, from CCN
//   ["send", t, { node, n, by? }]                     players send troops from the pool at a node (on an ally's
//                                                     node: knock back its attackers, then repair it)
//   ["place", t, { node, front, n }]                  admin: a front moves banked troops onto a node; onto another
//                                                     front's node next to its own, that's an attack (see BATTLE)
//   ["pull", t, { node, n, front? }]                  admin: troops off a node, back to their bank; front = the attackers
//   ["order", t, { node }]                            admin: add or remove a node from the major order
//   ["clearorders", t]
//   ["own", t, { node, front: id|null }]              admin, edit board: set a node's owner
//   ["troops", t, { node, n }]                        admin, edit board: add (or remove, n < 0) troops
//   ["hp", t, { node, hp }]                           admin, edit board: set a node's health
//   ["pool", t, { n }]  ["bank", t, { front, n }]     admin: add to (or take from) the pool or a bank
//   ["front", t, { id, name?, color?, dir?, span?, on?, shield?, side? }]   admin: add a front or change one;
//                                                     shield: players can't attack its nodes (they can still clear their own);
//                                                     side: "enemy" (the default), "friend" or "neutral" (see below);
//                                                     it can change at any time
//   ["unfront", t, { id }]                            admin: remove a front for good
//   ["say", t, { text }]                              admin: a line in the war log
//   ["later", t, { id, at, moves: [[type, data], ...], label? }]   admin: moves that happen by themselves at "at"
//   ["cancel", t, { id }]                             admin: drop a "later" that hasn't happened yet
// A front can also have: shield, bio, a personality (attack, tough, heal) and auto (auto-pilot, see AUTO).
// A neutral front fights nobody: it never moves onto players' nodes or attacks other fronts (auto-pilot does
// nothing), and only holds its own ground. Players and enemy fronts can both attack and take its nodes.
// A friendly front fights on the players' side: it keeps its own ground, never moves onto players'
// nodes, and only attacks enemy fronts (on auto-pilot too); enemy fronts can still attack it. Players can't
// attack it, but can send troops onto its nodes to knock back attackers and repair them, and its ground counts
// as players' lines, so enemy nodes next to it can be attacked. Its nodes can be in a major order to hold, and
// an enemy node in one to take is done if it takes it.
// node is a node's name, like "G-01", or "Core Systems".
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.FrontWar = make();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const HOUR = 3600000;
  const LEVEL = { Easy: 0.6, Normal: 1, Hard: 1.6 };
  const FRONT_TROOPS = 700; // troops each front has for the whole war (times the level)
  const EARN = { checkin: 15, order: 25, chat: 3 }; // troops each bit of player activity adds to the pool
  const BUY_MAX = 100000; // most troops one purchase can add
  const DRAIN = 0.25; // health a player node loses per hour for each enemy troop on it
  const HIT = 2.5; // health an enemy node loses for each player troop that gets through
  const REGEN = 1; // health a node gets back per hour, only while its owner's troops sit on it and nothing hurts it
  // Front against front: attackers sit on the other front's node and a battle is rolled every hour until the
  // node falls (health 0) or the attackers are all knocked back to their bank. Each side's luck is 0.5 to 1.5,
  // rolled from the war's start time, the hour and the node, so every replay rolls the same.
  const BATTLE = {
    hit: 0.5, // health off the node per attacking troop per hour (times luck)
    kill: 0.08, // defenders knocked back per attacking troop per hour (times luck)
    guard: 4, // the node fights back like this many extra defenders
    back: 0.1 // attackers knocked back per defender (and guard) per hour (times luck)
  };
  // A front's personality: each is times the normal rate, from 0 (heal only) or 0.25 to 2.
  //   attack: how fast its troops drain player nodes (and hit in front battles)
  //   tough:  how much player hits on its nodes are cut down (2 = they do half)
  //   heal:   how fast its nodes heal while its troops sit on them
  const TRAITS = { attack: [0.25, 2], tough: [0.25, 2], heal: [0, 3] };
  // Auto-pilot: every "every" hours the front puts "commit"% of its bank onto up to "waves" nodes it can reach,
  // picked by "target": weak (lowest health), core (closest to Core Systems), orders (the major order's
  // nodes first), random. "fronts": it may attack other fronts too. Picks are rolled like battles.
  const AUTO = { every: [1, 12, 3], commit: [5, 60, 20], waves: [1, 6, 2], targets: ["weak", "core", "orders", "random"] };
  const LATER_MAX_DAYS = 30, LATER_MAX_MOVES = 60, LATER_TYPES = ["place", "pull", "order", "clearorders", "say", "front", "pause", "resume", "end", "own", "troops", "hp", "bank", "pool"];
  const RULES = 3; // bump when the rules change, so saved snapshots from older rules aren't used
  const FEED_MAX = 60, REJECT_MAX = 20;
  const PALETTE = ["#ffb22e", "#ff4d4d", "#b48cff", "#1ff2ff", "#ff2fe0", "#ffe14a", "#ff8a3d", "#c7cfe0"];
  const DEFAULT_FRONTS = [{ id: "a", name: "Front 1", color: "#ffb22e", dir: 0, span: 90 }];

  // The map: 7 rings of nodes around Core Systems. Seeded, so every copy draws the same map.
  const P = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return [500 + Math.cos(a) * r, 500 + Math.sin(a) * r]; };
  const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const GRAPH = (() => {
    let seed = 9;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const nodes = [], rings = [], RADII = [100, 152, 204, 256, 308, 360, 412];
    RADII.forEach((R, k) => {
      const n = Math.round((2 * Math.PI * R) / 60), ring = [];
      for (let i = 0; i < n; i++) {
        const deg = (((i + 0.5 + (rnd() - 0.5) * 0.55) / n) * 360 + 360) % 360, r = R + (rnd() - 0.5) * 24;
        const [x, y] = P(deg, r);
        ring.push(nodes.push({ x, y, r, deg, k }) - 1);
      }
      rings.push(ring);
    });
    const edges = new Set(), link = (a, b) => edges.add(a < b ? `${a}-${b}` : `${b}-${a}`);
    const d2 = (a, b) => (nodes[a].x - nodes[b].x) ** 2 + (nodes[a].y - nodes[b].y) ** 2;
    rings.forEach((ring, k) => ring.forEach((id, i) => {
      if (rnd() < 0.55) link(id, ring[(i + 1) % ring.length]);
      if (k > 0) {
        const near = rings[k - 1].slice().sort((a, b) => d2(id, a) - d2(id, b));
        link(id, near[0]);
        if (rnd() < 0.22) link(id, near[1]);
      }
    }));
    const hq = nodes.push({ x: 500, y: 500, r: 0, deg: 0, k: -1, hq: true }) - 1;
    rings[0].forEach((id) => link(hq, id));
    const list = [...edges].map((e) => e.split("-").map(Number));
    const adj = nodes.map(() => []);
    for (const [a, b] of list) { adj[a].push(b); adj[b].push(a); }
    rings.forEach((ring, k) => ring.slice().sort((a, b) => nodes[a].deg - nodes[b].deg).forEach((id, i) => { nodes[id].name = `${"ABCDEFG"[k]}-${String(i + 1).padStart(2, "0")}`; }));
    nodes[hq].name = "Core Systems";
    return { nodes, edges: list, adj, hq, radii: RADII };
  })();
  const N = GRAPH.nodes, ADJ = GRAPH.adj, HQ = GRAPH.hq;
  const BY_NAME = Object.fromEntries(N.map((n, i) => [n.name.toLowerCase(), i]));
  BY_NAME["outer heaven"] = HQ; // the centre's old name, so older moves and commands still work
  const nodeOf = (v) => (Number.isInteger(v) && v >= 0 && v < N.length ? v : BY_NAME[String(v ?? "").trim().toLowerCase()]);

  // ---- reading the state ----
  const on = (s) => s.fronts.filter((f) => f.on !== false);
  const ids = (s) => on(s).map((f) => f.id);
  const frontById = (s, id) => s.fronts.find((f) => f.id === id);
  const name = (s, id) => frontById(s, id)?.name ?? "the enemy";
  const regionOf = (fronts, i) => {
    if (N[i].hq) return null;
    let best = null, bd = 999;
    for (const f of fronts) { if (f.on === false) continue; const d = angDiff(N[i].deg, f.dir); if (d <= f.span / 2 && d < bd) { best = f.id; bd = d; } }
    return best;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const SIDES = ["enemy", "friend", "neutral"];
  const sideOf = (s, id) => frontById(s, id)?.side ?? "enemy";
  const friend = (s, id) => id != null && sideOf(s, id) === "friend";
  const neutral = (s, id) => id != null && sideOf(s, id) === "neutral";
  const fights = (s, id) => !neutral(s, id); // neutral fronts never attack anyone
  const allied = (s, i) => s.own[i] === "f" && friend(s, s.of[i]); // an ally's node
  const ours = (s, i) => s.own[i] === "u" || allied(s, i); // players' lines: their nodes and allies'
  const trait = (s, f, k) => frontById(s, f)?.[k] ?? 1;
  // health one player troop takes off an enemy node (less on a tough front's)
  const hitOn = (s, i) => (s.own[i] === "f" ? HIT / trait(s, s.of[i], "tough") : HIT);
  const spare = (s, f) => (s.total[f] ?? 0) - s.them.reduce((a, v, i) => a + (s.tf[i] === f ? v : 0), 0) - s.atk.reduce((a, v, i) => a + (s.af[i] === f ? v : 0), 0);
  // fronts that can attack another front's node: one with ground next to it, if no other front is attacking it
  // (allies don't attack each other)
  const attackersFor = (s, i) => (s.own[i] !== "f" ? [] : ids(s).filter((f) => f !== s.of[i] && fights(s, f) && !(friend(s, f) && allied(s, i)) && (s.af[i] == null || s.af[i] === f) && ADJ[i].some((j) => s.own[j] === "f" && s.of[j] === f)));
  // an enemy node next to players' lines
  const touching = (s, i) => s.own[i] === "f" && !allied(s, i) && ADJ[i].some((j) => ours(s, j));
  const edge = (i) => N[i].k === 6;
  const live = (s) => s.war === "on" && !s.paused;
  const rate = (s, i) => (s.own[i] === "u" && s.them[i] && sideOf(s, s.tf[i]) === "enemy" ? s.them[i] * DRAIN * trait(s, s.tf[i], "attack") : 0);
  const heals = (s, i) => s.own[i] === "f" && s.them[i] > 0 && !s.atk[i];
  // where players can send: an enemy node next to our lines, one of ours that is under attack or hurt, or an
  // ally's that is under attack or hurt
  const shielded = (s, i) => s.own[i] === "f" && frontById(s, s.of[i])?.shield === true;
  const canSend = (s, i) => i != null && ((touching(s, i) && !shielded(s, i)) || (s.own[i] === "u" && (s.them[i] > 0 || s.hp[i] < 100)) || (allied(s, i) && (s.atk[i] > 0 || s.hp[i] < 100)));
  // which fronts can put troops on a node: an enemy node's owner; for a player node, any front next to it,
  // and on the outer edge the front whose region it is (any front, in the gaps between regions)
  const frontsFor = (s, i) => {
    if (i == null) return [];
    if (s.own[i] === "f") return [s.of[i], ...attackersFor(s, i)];
    if (s.them[i]) return sideOf(s, s.tf[i]) === "enemy" ? [s.tf[i]] : [];
    const near = new Set(ADJ[i].filter((j) => s.own[j] === "f").map((j) => s.of[j]));
    if (edge(i)) { const r = regionOf(s.fronts, i); (r ? [r] : ids(s)).forEach((f) => near.add(f)); }
    return ids(s).filter((f) => near.has(f) && sideOf(s, f) === "enemy"); // allies and neutrals never move onto players' nodes
  };

  // ---- changing it ----
  const say = (s, kind, text) => { s.feed.unshift({ at: s.now, kind, text }); s.feed.length = Math.min(s.feed.length, FEED_MAX); };
  const reject = (s, move, why) => { s.rejected.unshift({ at: s.now, move: move[0], why }); s.rejected.length = Math.min(s.rejected.length, REJECT_MAX); };

  function blank(t, opts = {}) {
    const level = LEVEL[opts.level] ? opts.level : "Normal";
    const fronts = (Array.isArray(opts.fronts) && opts.fronts.length ? opts.fronts : DEFAULT_FRONTS).map(cleanFront).filter(Boolean);
    const s = {
      war: "on", paused: false, started: t, level, now: t, hours: 0, nextHour: t + HOUR,
      own: N.map(() => "u"), of: N.map(() => null), hp: N.map(() => 100), them: N.map(() => 0), tf: N.map(() => null),
      atk: N.map(() => 0), af: N.map(() => null), bat: N.map(() => null), // front-v-front: attackers, their front, the battle so far
      fronts, total: Object.fromEntries(fronts.map((f) => [f.id, Math.round(FRONT_TROOPS * LEVEL[level])])),
      troops: 0, orders: [], feed: [], rejected: [], queue: [], stats: { earned: 0, sent: 0, taken: 0, lost: 0 }
    };
    say(s, "war", "A new war has begun.");
    return s;
  }
  function cleanFront(f) {
    if (!f || typeof f !== "object" || !/^[a-z0-9_-]{1,12}$/i.test(String(f.id ?? ""))) return null;
    return {
      id: String(f.id), name: String(f.name ?? "Front").slice(0, 28) || "Front",
      color: /^#[0-9a-f]{6}$/i.test(f.color ?? "") ? f.color.toLowerCase() : PALETTE[0],
      dir: (((Math.round(Number(f.dir) || 0)) % 360) + 360) % 360,
      span: Math.min(150, Math.max(30, Math.round(Number(f.span) || 90))), on: f.on !== false, shield: f.shield === true, side: SIDES.includes(f.side) ? f.side : "enemy",
      bio: String(f.bio ?? "").trim().slice(0, 600),
      ...Object.fromEntries(Object.entries(TRAITS).map(([k, [lo, hi]]) => [k, clamp(Math.round((Number(f[k] ?? 1) || (k === "heal" && Number(f[k]) === 0 ? 0 : 1)) * 4) / 4, lo, hi)])),
      auto: cleanAuto(f.auto)
    };
  }
  function cleanAuto(a) {
    if (!a || typeof a !== "object") return { on: false, every: AUTO.every[2], commit: AUTO.commit[2], waves: AUTO.waves[2], target: "weak", fronts: false };
    const num = (v, [lo, hi, def]) => clamp(Math.round(Number(v ?? def)) || def, lo, hi);
    return { on: a.on === true, every: num(a.every, AUTO.every), commit: num(a.commit, AUTO.commit), waves: num(a.waves, AUTO.waves), target: AUTO.targets.includes(a.target) ? a.target : "weak", fronts: a.fronts === true };
  }
  function settle(s, i, kind, state, text) {
    const o = s.orders.find((x) => x.node === i && x.kind === kind && x.state === "open");
    if (!o) return;
    o.state = state; say(s, state === "done" ? "win" : "loss", text);
    if (!s.orders.some((x) => x.state === "open")) {
      const all = s.orders.every((x) => x.state === "done");
      say(s, all ? "win" : "loss", all ? "Major order complete." : "Major order over: not every objective was met.");
    }
  }
  function capture(s, i) {
    const f = s.of[i]; s.own[i] = "u"; s.of[i] = null; s.them[i] = 0; s.tf[i] = null; s.hp[i] = 100; s.stats.taken++; endBattle(s, i);
    say(s, "win", `Players took ${N[i].name} from ${name(s, f)}.`);
    settle(s, i, "take", "done", `Objective done: players took ${N[i].name}.`);
  }
  const endBattle = (s, i) => { s.atk[i] = 0; s.af[i] = null; s.bat[i] = null; };
  // a number from 0 to 1, the same on every replay for this war, hour, node and draw
  function roll(s, i, k) {
    let h = (Math.imul(s.started / 1000 | 0, 2654435761) ^ Math.imul(s.hours + 1, 40503) ^ Math.imul(i + 1, 2246822519) ^ Math.imul(k + 1, 3266489917)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296;
  }
  function battle(s, i) {
    const A = s.af[i], D = s.of[i], b = (s.bat[i] ??= { hours: 0, lostA: 0, lostD: 0, hp0: s.hp[i] });
    const la = 0.5 + roll(s, i, 0), ld = 0.5 + roll(s, i, 1), a = s.atk[i], d = s.them[i];
    const atA = trait(s, A, "attack"), toD = trait(s, D, "tough");
    const kd = Math.min(d, Math.round(a * BATTLE.kill * la * atA)), ka = Math.min(a, Math.round((d + BATTLE.guard) * BATTLE.back * ld * toD));
    s.hp[i] = Math.max(0, Math.round((s.hp[i] - (a * BATTLE.hit * la * atA) / toD) * 10) / 10);
    s.them[i] -= kd; s.atk[i] -= ka; b.hours++; b.lostA += ka; b.lostD += kd;
    const where = N[i].name;
    if (s.hp[i] <= 0) {
      const left = s.atk[i];
      s.of[i] = A; s.them[i] = left; s.tf[i] = A; s.hp[i] = 100; endBattle(s, i);
      say(s, "clash", `${name(s, A)} took ${where} from ${name(s, D)} after ${b.hours}h of fighting. ${left} of its troops hold it.`);
      if (friend(s, A)) settle(s, i, "take", "done", `Objective done: ${name(s, A)} took ${where} for the players.`);
      if (friend(s, D)) settle(s, i, "hold", "failed", `Objective failed: ${where} was lost.`);
      return;
    }
    if (!s.atk[i]) {
      endBattle(s, i);
      say(s, "clash", `${name(s, A)}'s attack on ${where} failed after ${b.hours}h. ${name(s, D)} held it, but lost ${b.lostD} troop${b.lostD === 1 ? "" : "s"} there and it's down to ${Math.ceil(s.hp[i])} HP${b.hp0 > s.hp[i] ? ` from ${Math.ceil(b.hp0)}` : ""}.`);
    }
  }
  function hour(s) {
    s.hours++;
    for (let i = 0; i < N.length; i++) if (s.atk[i] > 0 && s.own[i] === "f") battle(s, i);
    for (let i = 0; i < N.length; i++) {
      const r = rate(s, i);
      if (r > 0) s.hp[i] = Math.max(0, s.hp[i] - r);
      else if (heals(s, i)) s.hp[i] = Math.min(100, Math.round((s.hp[i] + REGEN * trait(s, s.of[i], "heal")) * 100) / 100);
      if (s.hp[i] > 0 || s.own[i] !== "u") continue;
      const f = s.tf[i]; s.own[i] = "f"; s.of[i] = f; s.hp[i] = 100; s.stats.lost++; // their troops stay on it
      say(s, "loss", `${name(s, f)} took ${N[i].name}.`);
      settle(s, i, "hold", "failed", `Objective failed: ${N[i].name} was lost.`);
    }
    on(s).forEach((f, k) => { if (f.auto?.on && s.hours % f.auto.every === 0) autoMove(s, f, k); });
  }
  // a front on auto-pilot puts part of its bank onto the nodes its settings pick
  function autoMove(s, f, k) {
    if (f.side === "neutral") return;
    const a = f.auto, budget = Math.floor((spare(s, f.id) * a.commit) / 100);
    if (budget < 1) return;
    const orders = new Set(s.orders.filter((o) => o.state === "open").map((o) => o.node));
    const cands = N.map((_, i) => i).filter((i) => i !== HQ && frontsFor(s, i).includes(f.id) && (f.side === "friend" ? s.own[i] === "f" && s.of[i] !== f.id && sideOf(s, s.of[i]) === "enemy" : s.own[i] === "u" || (a.fronts && s.of[i] !== f.id)));
    if (!cands.length) return;
    const luck = (i) => roll(s, i, 11 + k);
    const score = {
      weak: (i) => s.hp[i] - (s.tf[i] === f.id ? s.them[i] : 0) + luck(i) * 5,
      core: (i) => N[i].k * 100 + s.hp[i] + luck(i) * 5,
      orders: (i) => (orders.has(i) ? 0 : 1000) + s.hp[i] + luck(i) * 5,
      random: (i) => luck(i)
    }[a.target];
    const picks = cands.sort((x, y) => score(x) - score(y)).slice(0, a.waves);
    const each = Math.floor(budget / picks.length);
    if (each < 1) return;
    for (const i of picks) apply(s, ["place", new Date(s.now).toISOString(), { node: N[i].name, front: f.id, n: each }]);
  }
  // run the clock: every whole hour since the last one, while the war is on and not paused
  function runTo(s, t) {
    while (s.nextHour <= t) {
      s.now = s.nextHour;
      if (live(s)) hour(s);
      s.nextHour += HOUR;
    }
    s.now = Math.max(s.now, t);
  }
  function setFrontOff(s, id) {
    const all = N.map((n, i) => i), held = all.filter((i) => s.own[i] === "f" && s.of[i] === id), out = all.filter((i) => s.them[i] && s.tf[i] === id);
    for (const i of held) { s.own[i] = "u"; s.of[i] = null; s.hp[i] = 100; }
    for (const i of new Set([...held, ...out])) { s.them[i] = 0; s.tf[i] = null; }
    for (const i of all) if (held.includes(i) || s.af[i] === id) endBattle(s, i);
    s.orders = s.orders.filter((o) => !held.includes(o.node) && !out.includes(o.node));
    return held.length;
  }

  // a front changing sides. Off the enemy side, its troops come off players' nodes; neutral, it calls off its
  // attacks too, and friendly, its attacks on allies. Orders follow: an ally's nodes are held, anyone else's taken.
  function switchSides(s, f, to) {
    const from = f.side ?? "enemy", mine = (i) => s.own[i] === "f" && s.of[i] === f.id;
    if (to !== "enemy") for (let i = 0; i < N.length; i++) if (s.own[i] === "u" && s.tf[i] === f.id) { s.them[i] = 0; s.tf[i] = null; }
    for (let i = 0; i < N.length; i++) if (s.af[i] === f.id && (to === "neutral" || (to === "friend" && friend(s, s.of[i])))) endBattle(s, i);
    const wrong = to === "friend" ? "take" : from === "friend" ? "hold" : null;
    if (wrong) s.orders = s.orders.filter((o) => !(o.state === "open" && o.kind === wrong && mine(o.node)));
    say(s, "war", to === "friend" ? `${f.name} is fighting on the players' side now.`
      : to === "neutral" ? `${f.name} stepped out of the fighting. It's neutral now.`
      : from === "friend" ? `${f.name} turned on the players.` : `${f.name} joined the fight against the players.`);
  }

  const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : NaN);
  // Each player's part, by Discord ID: moves made through Core Systems say who made them ("by"). Only counts;
  // nothing in the war depends on it. Personnel's War tab shows it.
  function credit(s, by, add, node) {
    if (!/^\d{15,25}$/.test(String(by ?? ""))) return;
    const p = ((s.players ??= {})[by] ??= { bought: 0, sent: 0, sends: 0, taken: 0, nodes: [], first: s.now, last: s.now });
    for (const [k, v] of Object.entries(add)) p[k] += v;
    if (node != null && !p.nodes.includes(N[node].name) && p.nodes.length < 200) p.nodes.push(N[node].name);
    p.last = s.now;
  }
  // apply one move at its time; returns a reason when it is refused
  function apply(s, move) {
    const [type, , d = {}] = move;
    const needLive = ["send", "place", "pull", "earn"];
    if (s.war !== "on" && type !== "start") return "No war is running.";
    if (needLive.includes(type) && s.paused) return "The war is paused.";
    const i = "node" in d ? nodeOf(d.node) : null;
    if ("node" in d && i == null) return `No node called ${d.node}.`;
    const n = int(d.n);
    switch (type) {
      case "end": s.war = "off"; say(s, "war", "The war is over."); return;
      case "pause": s.paused = true; say(s, "war", "The war is paused."); return;
      case "resume": s.paused = false; say(s, "war", "The war is back on."); return;
      case "earn": {
        if (d.kind === "buy") {
          const n2 = int(d.n);
          if (!(n2 >= 1 && n2 <= BUY_MAX)) return `Buy 1 to ${BUY_MAX} troops.`;
          s.troops += n2; s.stats.earned += n2;
          credit(s, d.by, { bought: n2 });
          say(s, "earn", `+${n2} troops to the player pool (bought).`);
          return;
        }
        if (!EARN[d.kind]) return "Unknown activity.";
        const count = d.kind === "chat" ? Math.min(Math.max(int(d.count) || 1, 1), 500) : 1, add = EARN[d.kind] * count;
        s.troops += add; s.stats.earned += add;
        say(s, "earn", `+${add} troops to the player pool (${{ checkin: "a check-in", order: "an order done", chat: count > 1 ? `${count} chat messages` : "chat" }[d.kind]}).`);
        return;
      }
      case "send": {
        if (!(n >= 1)) return "Send at least 1 troop.";
        if (shielded(s, i)) return `${N[i].name} belongs to ${name(s, s.of[i])}, which can't be attacked.`;
        if (!canSend(s, i)) return `${N[i].name} can't be reached from our lines.`;
        if (s.troops < n) return `The pool has only ${s.troops} troops.`;
        s.troops -= n;
        if (allied(s, i)) {
          // help an ally hold it: knock its attackers back to their bank, then repair it
          const A = s.af[i], k = Math.min(n, s.atk[i]), rest = n - k, parts = [];
          if (k) { s.atk[i] -= k; parts.push(`${k} of ${name(s, A)}'s attackers pushed back to its bank`); if (!s.atk[i]) { endBattle(s, i); parts.push("the attack is broken"); } }
          const used = Math.min(rest, Math.ceil((100 - s.hp[i]) / HIT)), fix = Math.min(100 - s.hp[i], used * HIT);
          if (fix) { s.hp[i] = Math.round((s.hp[i] + fix) * 10) / 10; parts.push(`${Math.round(fix * 10) / 10} health repaired`); }
          if (rest > used) { s.troops += rest - used; parts.push(`${rest - used} not needed, back in the pool`); }
          s.stats.sent += n - Math.max(0, rest - used);
          credit(s, d.by, { sent: n - Math.max(0, rest - used), sends: 1 }, i);
          say(s, "fight", `Players sent ${n} troops to help ${name(s, s.of[i])} hold ${N[i].name}${parts.length ? `: ${parts.join(", ")}` : ""}.`);
          return;
        }
        const f = s.tf[i], k = Math.min(n, s.them[i]), rest = n - k;
        s.them[i] -= k;
        if (!s.them[i] && s.own[i] === "u") s.tf[i] = null;
        const parts = k ? [`${k} enemy troops pushed back to ${name(s, f)}'s bank`] : [];
        const per = hitOn(s, i), room = s.own[i] === "f" ? s.hp[i] : 100 - s.hp[i], used = Math.min(rest, Math.ceil(room / per)), dmg = Math.min(room, used * per);
        if (dmg) { s.hp[i] += s.own[i] === "f" ? -dmg : dmg; parts.push(`${Math.round(dmg * 10) / 10} health ${s.own[i] === "f" ? "off" : "repaired"}`); }
        if (rest > used) { s.troops += rest - used; parts.push(`${rest - used} not needed, back in the pool`); }
        s.stats.sent += n - Math.max(0, rest - used);
        credit(s, d.by, { sent: n - Math.max(0, rest - used), sends: 1 }, i);
        say(s, "fight", `Players sent ${n} troops at ${N[i].name}${parts.length ? `: ${parts.join(", ")}` : ""}.`);
        if (s.own[i] === "f" && s.hp[i] <= 0) { capture(s, i); credit(s, d.by, { taken: 1 }); }
        return;
      }
      case "place": {
        if (!(n >= 1)) return "Place at least 1 troop.";
        if (!frontsFor(s, i).includes(d.front)) return `${name(s, d.front)} can't reach ${N[i].name}.`;
        if (spare(s, d.front) < n) return `${name(s, d.front)} has only ${spare(s, d.front)} troops banked.`;
        if (s.own[i] === "f" && s.of[i] !== d.front) {
          const more = s.atk[i] > 0; s.atk[i] += n; s.af[i] = d.front;
          say(s, "clash", more ? `${name(s, d.front)} sent ${n} more troops into the fight for ${N[i].name}.` : `${name(s, d.front)} attacked ${N[i].name} (${name(s, s.of[i])}) with ${n} troops.`);
          return;
        }
        s.them[i] += n; s.tf[i] = d.front;
        say(s, "alert", s.own[i] === "u" ? `${name(s, d.front)} moved ${n} troops onto ${N[i].name}.` : `${name(s, d.front)} reinforced ${N[i].name} with ${n} troops.`);
        return;
      }
      case "pull": {
        if (!(n >= 1)) return "Pull at least 1 troop.";
        if (d.front != null && d.front === s.af[i]) {
          const k = Math.min(n, s.atk[i]); s.atk[i] -= k;
          if (!s.atk[i]) endBattle(s, i);
          say(s, "clash", s.atk[i] ? `${name(s, d.front)} pulled ${k} attackers back from ${N[i].name}.` : `${name(s, d.front)} called off its attack on ${N[i].name}.`);
          return;
        }
        if (!s.them[i]) return `No enemy troops on ${N[i].name}.`;
        const f = s.tf[i], k = Math.min(n, s.them[i]); s.them[i] -= k;
        if (!s.them[i] && s.own[i] === "u") s.tf[i] = null;
        say(s, "fight", `${name(s, f)} pulled ${k} troops off ${N[i].name}.`);
        return;
      }
      case "order": {
        const o = s.orders.find((x) => x.node === i && x.state === "open");
        if (o) { s.orders = s.orders.filter((x) => x !== o); say(s, "war", `${N[i].name} taken off the major order.`); return; }
        const take = s.own[i] === "f" && !allied(s, i);
        s.orders = [...s.orders.filter((x) => x.state === "open"), { node: i, kind: take ? "take" : "hold", state: "open" }];
        say(s, "order", take ? `Major order: take ${N[i].name} (${name(s, s.of[i])}).` : `Major order: hold ${N[i].name}${s.own[i] === "f" ? ` with ${name(s, s.of[i])}` : ""}.`);
        return;
      }
      case "clearorders": s.orders = []; say(s, "war", "Major order cleared."); return;
      case "own": {
        if (d.front != null && !ids(s).includes(d.front)) return "No such front.";
        s.them[i] = 0; s.tf[i] = null; s.hp[i] = 100; endBattle(s, i);
        if (d.front != null && i !== HQ) { s.own[i] = "f"; s.of[i] = d.front; } else { s.own[i] = "u"; s.of[i] = null; }
        return;
      }
      case "troops": {
        // the front's total moves with them, so its bank stays the same
        if (!Number.isFinite(n) || !n) return "Give a number of troops.";
        const f = s.own[i] === "f" ? s.of[i] : s.tf[i] || d.front || frontsFor(s, i)[0] || regionOf(s.fronts, i) || ids(s)[0];
        if (!f || !ids(s).includes(f)) return "No front to give troops to.";
        if (s.own[i] === "u" && s.them[i] && s.tf[i] !== f) return "Another front's troops are already there.";
        const k = Math.max(-s.them[i], n);
        s.them[i] += k; s.total[f] += k; s.tf[i] = s.them[i] || s.own[i] === "f" ? f : null;
        return;
      }
      case "hp": { const h = Number(d.hp); if (!(h >= 1 && h <= 100)) return "Health is 1 to 100."; s.hp[i] = Math.round(h * 10) / 10; return; }
      case "pool": if (!Number.isFinite(n)) return "Give a number."; s.troops = Math.max(0, s.troops + n); return;
      case "bank": {
        if (!frontById(s, d.front) || !Number.isFinite(n)) return "No such front.";
        s.total[d.front] = Math.max(s.total[d.front] - spare(s, d.front), s.total[d.front] + n);
        return;
      }
      case "front": {
        const had = frontById(s, d.id);
        const next = cleanFront({ ...(had || { name: `Front ${s.fronts.length + 1}`, color: PALETTE[s.fronts.length % PALETTE.length], dir: 0, span: 90 }), ...d, on: "on" in d ? d.on : had ? had.on : true });
        if (!next) return "A front needs an id of letters and numbers.";
        if (had && "shield" in d && !!had.shield !== next.shield) say(s, "war", next.shield ? `${next.name} can't be attacked by players now.` : `Players can attack ${next.name} again.`);
        if (!had) { s.fronts.push(next); s.total[next.id] = Math.round(FRONT_TROOPS * LEVEL[s.level]); say(s, "war", next.side === "friend" ? `${next.name} joined the war on the players' side.` : next.side === "neutral" ? `${next.name} appeared, neutral.` : `${next.name} joined the war.`); return; }
        if ((had.side ?? "enemy") !== next.side) switchSides(s, had, next.side);
        if (had.on && !next.on) { const k = setFrontOff(s, had.id); say(s, "war", k ? `${had.name} left the war. ${k === 1 ? "Its node" : `Its ${k} nodes`} went back to the players.` : `${had.name} left the war.`); }
        else if (!had.on && next.on) say(s, "war", `${next.name} joined the war.`);
        Object.assign(had, next);
        return;
      }
      case "unfront": {
        const f = frontById(s, d.id); if (!f) return "No such front.";
        if (f.on) setFrontOff(s, f.id);
        s.fronts = s.fronts.filter((x) => x !== f); delete s.total[f.id];
        say(s, "war", `${f.name} left the war.`);
        return;
      }
      case "later": {
        const at = Date.parse(d.at), list = Array.isArray(d.moves) ? d.moves : [], id = String(d.id ?? "").slice(0, 40);
        if (!id) return "A scheduled move needs an id.";
        if (!(at > s.now) || at - s.now > LATER_MAX_DAYS * 86400000) return `Schedule it between now and ${LATER_MAX_DAYS} days from now.`;
        if (!list.length || list.length > LATER_MAX_MOVES || !list.every((m) => Array.isArray(m) && LATER_TYPES.includes(m[0]))) return "Nothing that can be scheduled.";
        s.queue = [...s.queue.filter((q) => q.id !== id), { id, at, moves: list.map(([t2, d2]) => [t2, d2 ?? {}]), label: String(d.label ?? "").slice(0, 80) }].sort((x, y) => x.at - y.at);
        return;
      }
      case "cancel": { const had = s.queue.length; s.queue = s.queue.filter((q) => q.id !== d.id); return had === s.queue.length ? "Nothing scheduled with that id." : undefined; }
      case "say": { const text = String(d.text ?? "").trim().slice(0, 280); if (!text) return "Nothing to say."; say(s, "admin", text); return; }
      default: return "Unknown move.";
    }
  }

  const time = (m) => new Date(m[1]).getTime();
  // Play the moves from the last "start" and run the clock to now. Returns null when no war was ever started.
  function replay(moves, now = Date.now()) {
    const list = moves.filter((m) => Array.isArray(m) && typeof m[0] === "string" && Number.isFinite(time(m))).map((m, k) => [m, k])
      .sort((a, b) => time(a[0]) - time(b[0]) || a[1] - b[1]).map(([m]) => m);
    const from = list.map((m) => m[0]).lastIndexOf("start");
    if (from < 0) return null;
    return play(blank(time(list[from]), list[from][2] || {}), list.slice(from + 1), now);
  }
  function play(s, list, now) {
    for (const m of list) {
      if (time(m) > now) break;
      advance(s, time(m));
      const why = apply(s, m);
      if (why) reject(s, m, why);
    }
    advance(s, now);
    return s;
  }
  // run the clock to t, doing scheduled moves at their own times along the way
  function advance(s, t) {
    while (s.queue.length && s.queue[0].at <= t) {
      const q = s.queue.shift();
      runTo(s, q.at);
      for (const [type, d] of q.moves) { const m = [type, new Date(q.at).toISOString(), d], why = apply(s, m); if (why) reject(s, m, why); }
    }
    runTo(s, t);
  }
  // A saved state at time "at", so a page doesn't replay the whole war: snapshot() makes it, resume() carries on
  // from it with the moves after it. Same result as replay(), as long as no move older than "at" turns up later.
  function snapshot(moves, at) { const s = replay(moves, at); return s && { rules: RULES, at: s.now, started: s.started, state: s }; }
  function resume(snap, moves, now = Date.now()) {
    const list = moves.filter((m) => Array.isArray(m) && typeof m[0] === "string" && Number.isFinite(time(m))).map((m, k) => [m, k])
      .sort((a, b) => time(a[0]) - time(b[0]) || a[1] - b[1]).map(([m]) => m);
    const last = list.map((m) => m[0]).lastIndexOf("start");
    const ok = snap && snap.rules === RULES && last >= 0 && time(list[last]) === snap.started && now >= snap.at;
    if (!ok) return replay(moves, now);
    return play(JSON.parse(JSON.stringify(snap.state)), list.filter((m) => time(m) > snap.at), now);
  }

  // what the page needs, small enough to save as JSON
  function view(s) {
    const open = s.orders.filter((o) => o.state === "open");
    return {
      war: s.war, paused: s.paused, started: new Date(s.started).toISOString(), at: new Date(s.now).toISOString(), nextHour: new Date(s.nextHour).toISOString(),
      level: s.level, hours: s.hours, troops: s.troops, fronts: s.fronts,
      banks: Object.fromEntries(s.fronts.map((f) => [f.id, { total: s.total[f.id], spare: spare(s, f.id) }])),
      // send: players can send troops there now; need: troops to take it (theirs) or clear and fully repair it (ours)
      nodes: N.map((n, i) => ({ name: n.name, own: s.own[i] === "f" ? s.of[i] : "us", hp: s.hp[i], them: s.them[i], tf: s.tf[i], atk: s.atk[i], af: s.af[i], send: canSend(s, i), eta: rate(s, i) > 0 ? Math.ceil(s.hp[i] / rate(s, i)) : null, need: allied(s, i) ? s.atk[i] + Math.ceil((100 - s.hp[i]) / HIT) : s.them[i] + Math.ceil((s.own[i] === "f" ? s.hp[i] : 100 - s.hp[i]) / hitOn(s, i)) })),
      orders: s.orders.map((o) => ({ node: N[o.node].name, kind: o.kind, state: o.state })), openOrders: open.length,
      feed: s.feed.map((f) => ({ ...f, at: new Date(f.at).toISOString() })), rejected: s.rejected.map((r) => ({ ...r, at: new Date(r.at).toISOString() })),
      stats: s.stats,
      players: Object.fromEntries(Object.entries(s.players ?? {}).map(([id, p]) => [id, { ...p, first: new Date(p.first).toISOString(), last: new Date(p.last).toISOString() }]))
    };
  }

  return { HOUR, LEVEL, FRONT_TROOPS, EARN, DRAIN, HIT, REGEN, BATTLE, TRAITS, AUTO, RULES, attackersFor, shielded, SIDES, sideOf, friend, neutral, allied, hitOn, snapshot, resume, PALETTE, GRAPH, P, angDiff, nodeOf, regionOf, spare, canSend, frontsFor, replay, view, blank, apply, runTo };
});
