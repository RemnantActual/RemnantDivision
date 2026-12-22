// Personnel's War tab: who has done what in the front-lines war, members and anyone else who played.
// The numbers come from the war's own file (board/data/front-war.json, written by the site's job from the
// replayed war: "players", by Discord ID). Core Systems only names the IDs ("warnames"): members by their
// server name, everyone else (the war map's login is open to anyone on Discord) by their Discord name.

const FILE = new URL("../board/data/front-war.json", import.meta.url);
let cached = null; // { at, war } for a minute, so a file and the tab don't both fetch it

async function warFile() {
  if (cached && Date.now() - cached.at < 60000) return cached.war;
  const res = await fetch(FILE, { cache: "no-cache" });
  if (!res.ok) throw new Error("The war's numbers aren't available right now. Try again in a minute.");
  cached = { at: Date.now(), war: await res.json() };
  return cached.war;
}

const plural = (n, one, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const dayOf = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 60 ? "within the hour" : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : dayOf(iso);
};

export function warViews({ ask, esc, view, loading, failed, avatar, canOpen }) {
  async function warView() {
    loading("Opening the war's numbers");
    let war, people;
    try {
      war = await warFile();
      const ids = Object.keys(war.players ?? {});
      people = ids.length ? (await ask("warnames", { ids })).people : [];
    } catch (e) { return failed(e); }
    const rows = Object.entries(war.players ?? {}).map(([id, p], k) => ({ ...p, who: people[k] ?? { id, name: "Unknown player", member: false } }))
      .sort((a, b) => b.sent - a.sent || b.taken - a.taken || b.bought - a.bought || new Date(b.last) - new Date(a.last));
    const outsiders = rows.filter((r) => !r.who.member).length;
    const status = war.war !== "on" ? "The war is over." : war.paused ? "The war is paused." : `The war is on: ${plural(war.hours, "hour")} in, ${plural(war.troops, "troop")} in the players' pool.`;

    view.innerHTML = `<h2>War <span class="note small">${rows.length}</span></h2>
      <p class="note small">${esc(status)} <a href="../board/war.html">Open the war map</a></p>
      <div class="wartotals">
        <div><b>${(war.stats?.sent ?? 0).toLocaleString()}</b><span>troops sent</span></div>
        <div><b>${(war.stats?.earned ?? 0).toLocaleString()}</b><span>troops earned</span></div>
        <div><b>${(war.stats?.taken ?? 0).toLocaleString()}</b><span>nodes taken</span></div>
        <div><b>${(war.stats?.lost ?? 0).toLocaleString()}</b><span>nodes lost</span></div>
      </div>
      ${rows.length ? `<ol class="warlist">${rows.map((r, i) => {
        const w = r.who, link = w.member && w.id && canOpen();
        const inner = `<span class="rank">${i + 1}</span>${avatar({ avatar: w.avatar, name: w.name })}<div class="t">
          <b>${esc(w.name)}</b>
          <span>${w.member ? esc(w.tierLabel ?? "Member") : "Not in the server"} · last active ${esc(ago(r.last))}</span>
          <span>${plural(r.sent, "troop")} sent in ${plural(r.sends, "send")}${r.nodes.length ? ` · ${plural(r.nodes.length, "node")}` : ""}${r.taken ? ` · ${plural(r.taken, "node")} taken` : ""}${r.bought ? ` · ${plural(r.bought, "troop")} bought` : ""}</span>
        </div>`;
        return `<li>${link ? `<a class="card" href="#file/${esc(w.id)}">${inner}</a>` : `<div class="card${w.member ? "" : " outsider"}">${inner}</div>`}</li>`;
      }).join("")}</ol>` : `<p class="note">No one has sent or bought troops yet.</p>`}
      <p class="note small">Counts what each player did on the map or with /war: troops actually sent (any not needed go back to the pool), nodes they finished taking, troops bought with tokens. Troops from chat and check-ins go to everyone's pool, so they aren't anyone's.${outsiders ? ` ${plural(outsiders, "player")} who ${outsiders === 1 ? "isn't" : "aren't"} in the server ${outsiders === 1 ? "is" : "are"} named by Discord.` : ""}</p>`;
  }

  // One member's line on their file, or nothing if they haven't played.
  async function fileLine(id) {
    const p = (await warFile()).players?.[id];
    if (!p) return "";
    return `<h3>War</h3><p>${plural(p.sent, "troop")} sent in ${plural(p.sends, "send")}${p.nodes.length ? `, at ${esc(p.nodes.slice(0, 8).join(", "))}${p.nodes.length > 8 ? ` and ${p.nodes.length - 8} more` : ""}` : ""}.${p.taken ? ` Finished taking ${plural(p.taken, "node")}.` : ""}${p.bought ? ` Bought ${plural(p.bought, "troop")}.` : ""}
      <span class="note small">Last active ${esc(ago(p.last))}. <a href="#war">Everyone's</a></span></p>`;
  }

  return { warView, fileLine };
}
