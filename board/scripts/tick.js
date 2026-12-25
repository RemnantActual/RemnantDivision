// The hourly job (.github/workflows/site.yml). It does four things:
// 1. Saves the board's posts to data/board.json, so visitors read a file from the site
//    instead of GitHub's API, which only allows 60 loads an hour per visitor's network.
// 2. Replays the front-lines war (war/front.js) from the "War moves" issue and saves it for the War tab
//    (data/front-moves.json, with a snapshot in data/front-snap.json) and for CCN's /war (data/front-war.json).
// 3. Saves the site's skin (data/skin.json) from the newest open "Front: ..." issue, for the bar (hub/hub.js).
// 4. Saves which sections are offline (data/sections.json) from the open "Sections offline" issue, for the bar too.
// It reads the same open issues the page does: only RemnantActual's.
"use strict";
const fs = require("fs");
const path = require("path");
const Front = require("../war/front");

// Where the posts and war moves are read from: this repo's issues.
const REPO = process.env.SOURCE_REPO || "RemnantActual/RemnantDivision";
// The war began on MessageBoard's "War moves" issue. Its moves, with the times GitHub gave them, are kept in
// war/archive.json and played before this repo's War moves comments, so the war carries on exactly as it was.
// Never edit it: the war is replayed from it.
const ARCHIVE = path.join(__dirname, "..", "war", "archive.json");
const archived = () => (fs.existsSync(ARCHIVE) ? JSON.parse(fs.readFileSync(ARCHIVE, "utf8")).moves ?? [] : []);
const AUTHOR = "RemnantActual";
const ROOT = path.join(__dirname, "..");

async function issues() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues?state=open&creator=${AUTHOR}&per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github.full+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": "outer-heaven-tick" }
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((i) => !i.pull_request && i.user.login === AUTHOR);
}

// The site's skin: what the newest open Front issue names, in its hidden front line or else in its title
// ("Front: Christmas"). Any name is passed on: a page ignores one it doesn't have.
const FRONT = /^\s*front\s*(?::|$)\s*/i;
function skinOf(list) {
  const newest = list.filter((i) => FRONT.test(i.title)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  return (newest?.body?.match(/<!-- front: ([a-z0-9-]+) -->/)?.[1] ?? newest?.title.replace(FRONT, "").trim().toLowerCase()) || null;
}

// The sections the Council has taken offline, by the ids hub/hub.js has: <!-- offline: war,oris -->
const OFFLINE = /^\s*sections offline\s*$/i;
function offlineOf(list) {
  const newest = list.filter((i) => OFFLINE.test(i.title)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
  return newest?.body?.match(/<!-- offline: ([a-z0-9, -]+) -->/)?.[1].split(",").map((s) => s.trim()).filter(Boolean) ?? [];
}

function save(file, data) {
  const target = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data));
}

// The front-lines war (war/front.js). Its moves are comments on the open "War moves" issue, one move
// per line: ["place", {"node": "G-01", "front": "a", "n": 40}]. Only comments by AUTHOR count, and each
// move's time is when GitHub received the comment, so nobody can backdate a move.
const MOVES = /^War moves$/i;
async function moveComments(issue) {
  const all = [];
  for (let page = 1; page <= 100; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues/${issue}/comments?per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": "outer-heaven-tick" }
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((c) => c.user?.login === AUTHOR);
}
function movesFrom(comments) {
  return comments.flatMap((c) => (c.body ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("[")).map((l) => {
    try { const [type, data] = JSON.parse(l); return typeof type === "string" ? [type, c.created_at, data ?? {}] : null; } catch { return null; }
  }).filter(Boolean));
}
async function frontWar(list, now) {
  const issue = list.find((i) => MOVES.test(i.title.trim()));
  if (!issue) return console.log("No War moves issue.");
  const all = [...archived(), ...movesFrom(await moveComments(issue.number))];
  // admin passwords ("lock" and "unlock" lines) aren't war moves: they go to their own file
  const LOCKS = ["lock", "unlock"], locks = new Map();
  for (const [type, at, d] of all.filter((m) => LOCKS.includes(m[0]))) {
    if (type === "unlock") locks.delete(String(d.id));
    else if (d.id && d.name && d.salt && d.iv && d.ct) locks.set(String(d.id), { id: String(d.id), name: String(d.name).slice(0, 24), salt: d.salt, iv: d.iv, ct: d.ct, iter: Number(d.iter) || 600000, at });
  }
  save("data/front-locks.json", { locks: [...locks.values()] });
  const moves = all.filter((m) => !LOCKS.includes(m[0]));
  const state = Front.replay(moves, now);
  if (!state) return console.log("No front war has been started.");
  save("data/front-moves.json", { at: new Date(now).toISOString(), issue: issue.number, moves: moves });
  save("data/front-war.json", Front.view(state));
  // where pages start replaying from, so they don't redo the whole war. 15 minutes back, in case a comment
  // posted just before this run hadn't shown up in GitHub's list yet.
  save("data/front-snap.json", Front.snapshot(moves, now - 15 * 60000));
  console.log(`Front war: ${state.war}, ${state.hours} hours run, ${state.rejected.length} moves refused`);
}

async function main() {
  const now = Date.now();
  const list = await issues();
  const keep = (i) => ({ number: i.number, title: i.title, body: i.body, body_html: i.body_html, created_at: i.created_at, user: { login: i.user.login } });
  save("data/board.json", { at: new Date(now).toISOString(), issues: list.filter((i) => !MOVES.test(i.title.trim())).map(keep) });
  save("data/skin.json", { skin: skinOf(list) });
  save("data/sections.json", { offline: offlineOf(list) });
  await frontWar(list, now);
}

if (require.main === module) main().catch((err) => { console.error(err); process.exit(1); });
module.exports = { skinOf, offlineOf };
