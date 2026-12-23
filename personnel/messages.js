// Messages: chat rooms by rank, direct messages, and a line between each new member and the Council (Core Systems: src/lib/chat.js).
//
// chat.open gives this page the rooms you may see, a key for each, and where the feed is: one Discord message that
// Core Systems rewrites when anything changes. The page reads that every few seconds, checks Core Systems signed it,
// and opens the rooms it has keys for. When the feed doesn't reach back far enough, it asks for the rest (chat.since).
//
// A message counts as read once its end has been on screen with this tab showing. Receipts go out together, a few
// seconds apart. Keys and messages are only kept in memory.

const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AAD = new TextEncoder().encode("chat");
const aes = (k) => crypto.subtle.importKey("raw", unb64(k), "AES-GCM", false, ["decrypt"]);
async function unseal(key, s) {
  const raw = unb64(s);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12), additionalData: AAD }, key, raw.subarray(12));
  return JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text());
}

let S = null; // everything Messages knows, for the member signed in now
const fresh = (who, tier) => ({ who, tier, rooms: new Map(), people: new Map(), room: null, n: 0, at: 0, opened: 0, tried: 0, which: Math.random() < 0.5 ? 0 : 1, miss: 0, every: 4, drafts: new Map(), showing: new Set(), edit: null, asking: null, reporting: null, reported: new Set(), reports: [], seenAt: 0, owed: new Map(), beat: 0 });

export function chatViews({ ask, tell, esc, view, loading, failed, session, api, unread: badge }) {
  const base = `${api ?? "https://discord.com/api"}/webhooks`;
  const mine = (m) => m.u === S.who;
  const live = () => view.isConnected && S && session()?.me?.id === S.who;

  // ---------- what's known ----------
  async function roomOf(x, had) {
    const room = had ?? { msgs: [], loaded: false, more: false, reads: {}, seen: new Set(), pend: [], rev: x.rev, last: x.last, upto: 0 };
    if (!room.loaded) { room.rev = x.rev; room.last = x.last; }
    Object.assign(room, { id: x.id, name: x.name, line: x.line, dm: x.dm, blocked: x.blocked, due: x.rev, tag: x.tag, kid: x.kid, key: await aes(x.key), rkid: x.rkid, rkey: x.rkey ? await aes(x.rkey) : null, count: x.unread, upto: Math.max(room.upto, x.upto) });
    if (!x.rkey) room.reads = {};
    return room;
  }
  async function open() {
    const me = session().me;
    if (S?.who !== me.id) S = fresh(me.id, me.tier);
    const st = S;
    st.tried = Date.now();
    const r = await ask("chat.open", /^(dm|line):/.test(st.room ?? "") ? { keep: st.room } : {});
    if (S !== st) return;
    st.sign = await crypto.subtle.importKey("spki", unb64(r.sign), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const rooms = new Map();
    for (const x of r.rooms) {
      rooms.set(x.id, await roomOf(x, st.rooms.get(x.id)));
    }
    Object.assign(st, { rooms, people: new Map(r.people.map(([id, name]) => [id, name])), writable: r.people.filter((p) => p[2]), you: r.you, reports: r.reports ?? [], seenAt: Date.now(), receipts: r.receipts, feeds: r.feeds, inbox: r.inbox, max: r.max, keepDays: r.keepDays, tier: me.tier, at: r.at, n: 0, miss: 0, opened: Date.now() });
    if (!rooms.has(st.room)) st.room = [...rooms.values()].find((x) => x.count)?.id ?? r.rooms[0].id;
  }
  // Everything after what you've read is loaded, so it can be counted here.
  const covers = (room) => room.loaded && (!room.more || !room.msgs.length || room.msgs[0].id <= room.upto);
  const waiting = (room) => room.msgs.filter((m) => m.id > room.upto && !mine(m) && !m.x);
  const count = (room) => (covers(room) ? waiting(room).length : room.count);

  // Puts messages (new or changed) into a room.
  function absorb(room, list) {
    for (const m of list) {
      if (m.id > room.last) { room.last = m.id; if (!mine(m) && !m.x) room.count++; }
      if (m.c) room.pend = room.pend.filter((p) => p.c !== m.c);
      if (!room.loaded) continue;
      const k = room.msgs.findIndex((x) => x.id === m.id);
      if (k !== -1) { if (m.rev >= room.msgs[k].rev) room.msgs[k] = m; }
      else if (!room.more || !room.msgs.length || m.id > room.msgs[0].id) room.msgs.push(m);
    }
    room.msgs.sort((a, b) => a.id - b.id);
  }
  async function catchUp(room) {
    if (room.id !== S.room && Date.now() - (room.asked ?? 0) < 15000) return;
    room.asked = Date.now();
    for (let more = true; more; ) {
      const r = await ask("chat.since", { room: room.id, rev: room.rev });
      absorb(room, r.m);
      if (r.m.length) room.rev = Math.max(room.rev, r.m.at(-1).rev);
      if (r.reads) room.reads = r.reads;
      more = r.more;
    }
  }
  async function older(room) {
    const r = await ask("chat.log", { room: room.id, before: room.msgs[0]?.id });
    const have = new Set(room.msgs.map((m) => m.id));
    room.msgs = [...r.m.filter((m) => !have.has(m.id)), ...room.msgs];
    room.more = r.more;
  }
  async function load(room) {
    const r = await ask("chat.log", { room: room.id });
    room.msgs = r.m; room.more = r.more; room.rev = r.rev; room.loaded = true;
    room.last = Math.max(room.last, r.m.at(-1)?.id ?? 0);
    if (r.reads) room.reads = r.reads;
    S.n = 0; // look at the feed again: something may have come in meanwhile
    for (let k = 0; k < 3 && !covers(room); k++) await older(room);
    room.from = waiting(room)[0]?.id ?? null; // where "New" goes
  }

  // ---------- the feed ----------
  // -> true when something changed
  async function readFeed() {
    // away for a while: the feed may have moved past things it told others
    if (Date.now() - S.seenAt > 60000 && Date.now() - S.tried > 10000) { await open(); return true; }
    const st = S, f = st.feeds?.[st.which];
    if (!f) { if (Date.now() - st.tried > 10000) await open(); return true; }
    const r = await fetch(`${base}/${f.webhook}/messages/${f.message}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (r.status === 429) { await sleep(1000 * ((await r.json().catch(() => ({}))).retry_after ?? 1)); return false; }
    const lost = async () => {
      st.which = 1 - st.which;
      if (++st.miss < 2 || Date.now() - st.tried < Math.min(60000, 5000 * st.miss)) return false;
      const miss = st.miss;
      await open(); // new keys or a new address
      st.miss = miss;
      return true;
    };
    if (!r.ok) return lost();
    const j = await r.json(), dot = j.content.indexOf("."), head = j.content.slice(dot + 1), blobs = (j.embeds ?? []).map((e) => e.description);
    let h = null;
    try {
      if (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, st.sign, unb64(j.content.slice(0, dot)), new TextEncoder().encode([head, ...blobs].join("\n")))) h = JSON.parse(head);
    } catch { /* not Core Systems' */ }
    if (!h) return lost();
    st.miss = 0; st.every = h.e; st.seenAt = Date.now();
    if (h.n <= st.n || h.n < st.at) return false; // seen, or from before the keys we have
    // someone started a conversation with you
    if (h.w?.[st.you] > st.at) { if (Date.now() - st.tried < 5000) return false; await open(); return true; }
    // a room's key was changed, or your rank was
    const stale = [...st.rooms.values()].some((x) => h.d[x.tag] && (h.d[x.tag][0] !== x.kid || (st.receipts && h.d[x.tag][2] !== x.rkid)))
      || session().me.tier !== st.tier;
    if (stale) {
      if (Date.now() - st.tried < 10000) return false;
      await sleep(Math.random() * 3000); // not everyone at once
      if (live()) await open();
      return true;
    }
    for (const room of st.rooms.values()) {
      const d = h.d[room.tag];
      if (!d) { if (room.loaded && room.due > room.rev) await catchUp(room); continue; } // too quiet to be in the feed
      const block = (kind) => blobs.find((b) => b.startsWith(`${room.tag}.${kind}.`))?.split(".")[2];
      const reads = room.rkey && block("r");
      if (reads) room.reads = await unseal(room.rkey, reads);
      if (d[1] <= room.rev) continue;
      const m = block("m"), v = m ? await unseal(room.key, m) : null;
      if (v && v.from <= room.rev) { absorb(room, v.m.filter((x) => x.rev > room.rev)); room.rev = d[1]; }
      else await catchUp(room);
    }
    const council = st.rooms.get("council"), mark = council && blobs.find((b) => b.startsWith(`${council.tag}.p.`))?.split(".")[2];
    if (mark) {
      const at = await unseal(council.key, mark);
      if (st.reportsAt && at !== st.reportsAt) st.reports = (await ask("chat.reports")).reports;
      st.reportsAt = at;
    }
    st.n = [...st.rooms.values()].some((x) => h.d[x.tag]?.[1] > x.rev) ? 0 : h.n; // something's still to be asked for: look again
    return true;
  }

  // ---------- receipts ----------
  // Moves "read up to" along the messages that have been on screen, and never past one that hasn't.
  function advance(room) {
    if (!covers(room)) return;
    let upto = room.upto;
    for (const m of room.msgs) {
      if (m.id <= upto) continue;
      if (!mine(m) && !m.x && !room.seen.has(m.id)) break;
      upto = m.id;
    }
    if (upto > room.upto) { room.upto = upto; S.owed.set(room.id, upto); paintRooms(); }
  }
  async function payReceipts() {
    const st = S;
    if (!st.owed.size && Date.now() - st.beat > 8 * 60000) st.owed.set(st.room, 0); // still here: Core Systems paces the feed by how many are
    for (const [room, upto] of [...st.owed]) {
      st.owed.delete(room); st.beat = Date.now();
      const code = st.inbox ? await tell({ op: "chat.read", room, upto }, st.inbox) : 404;
      if (code >= 200 && code < 300) continue;
      if (code === 404 || code === 401) await ask("chat.read", { room, upto }).catch(() => {});
      else if (!st.owed.has(room)) st.owed.set(room, upto); // later
    }
  }

  // ---------- drawing ----------
  const $ = (q) => view.querySelector(q);
  const time = (at) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (at) => new Date(at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const text = (t) => esc(t).replace(/\bhttps?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s])+/g, (u) => { const end = u.match(/[.,!?:;)]+$/)?.[0] ?? "", a = end ? u.slice(0, -end.length) : u; return `<a href="${a}" target="_blank" rel="noopener noreferrer">${a}</a>${end}`; });

  function receipt(room, m) {
    if (!mine(m) || m.x) return "";
    if (!S.receipts) return "";
    if (room.dm) {
      const [upto, at] = room.reads[room.dm] ?? [0, 0];
      if (upto < m.id) return `<span class="rc">Sent</span>`;
      return `<span class="rc">Read${upto === m.id && at ? ` ${day(at) === day(Date.now()) ? "" : `${esc(new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" }))}, `}${esc(time(at))}` : ""}</span>`;
    }
    const ids = Object.entries(room.reads).filter(([id, upto]) => id !== S.who && upto >= m.id && !(id === "council" && S.tier === "council")).map(([id]) => id);
    if (!ids.length) return `<span class="rc">Sent</span>`;
    const names = ids.map((id) => (id === "council" ? "the Council" : S.people.get(id) ?? "Someone")).sort((a, b) => a.localeCompare(b));
    if (room.line) return `<span class="rc">Read by ${esc(names[0])}</span>`;
    return `<details class="rc" data-id="${m.id}"${S.showing.has(m.id) ? " open" : ""}><summary>Read by ${ids.length}</summary>${names.map(esc).join(", ")}</details>`;
  }
  function rowsOf(room) {
    const rows = [];
    let prev = null;
    for (const m of [...room.msgs, ...room.pend]) {
      if (!prev || day(prev.at) !== day(m.at)) { rows.push([`d${day(m.at)}`, `<div class="day">${esc(day(m.at))}</div>`]); prev = null; }
      if (m.id && m.id === room.from) { rows.push(["new", `<div class="newline">New</div>`]); prev = null; }
      const head = !prev || prev.u !== m.u || m.at - prev.at > 5 * 60000;
      let body, foot = "";
      if (m.x) body = `<p class="gone">${m.x === "council" ? "Removed by the Council" : "Message deleted"}</p>`;
      else if (S.edit === m.id && m.id) body = `<form class="editing"><textarea maxlength="${S.max}" aria-label="Edit your message">${esc(m.t)}</textarea><div class="row"><button class="btn main" type="submit">Save</button><button class="btn" type="button" data-act="unedit">Cancel</button></div></form>`;
      else {
        body = `<p class="t">${text(m.t)}${m.e ? ` <span class="ed">(edited)</span>` : ""}</p>`;
        if (!m.id) foot = m.err ? `<span class="rc bad">Not sent: ${esc(m.err)}</span> <button type="button" data-act="retry" data-c="${esc(m.c)}">Try again</button> <button type="button" data-act="drop" data-c="${esc(m.c)}">Discard</button>` : `<span class="rc">Sending</span>`;
        else if (S.asking === m.id) foot = `<span class="rc">${mine(m) ? "Delete this message?" : `Remove ${esc(m.n)}'s message?`}</span> <button type="button" data-act="del" data-id="${m.id}">Yes</button> <button type="button" data-act="undel">No</button>`;
        else if (S.reporting === m.id) foot = `<form class="report" data-id="${m.id}"><p>The Council will see this message, who sent it, your name and your note. Nothing else from this conversation.</p><input type="text" maxlength="300" placeholder="What's wrong? (optional)" aria-label="A note for the Council"><div class="row"><button class="btn main" type="submit">Report</button><button class="btn" type="button" data-act="unreport">Cancel</button></div></form>`;
        else foot = `${receipt(room, m)}${S.reported.has(m.id) ? `<span class="rc">Reported to the Council</span>` : ""}<span class="acts">${room.dm && !mine(m) && !S.reported.has(m.id) ? `<button type="button" data-act="askreport" data-id="${m.id}">Report</button>` : ""}${mine(m) ? `<button type="button" data-act="edit" data-id="${m.id}">Edit</button>` : ""}${mine(m) || (S.tier === "council" && !room.dm) ? `<button type="button" data-act="askdel" data-id="${m.id}">${mine(m) ? "Delete" : "Remove"}</button>` : ""}</span>`;
      }
      rows.push([m.id ? `m${m.id}` : `p${m.c}`, `<div class="m${mine(m) ? " mine" : ""}${head ? " head" : ""}">${head ? `<div class="by"><b>${esc(m.n)}</b> <time>${esc(time(m.at))}</time></div>` : ""}${body}${foot ? `<div class="foot">${foot}</div>` : ""}<i class="end" data-id="${m.id ?? ""}"></i></div>`]);
      prev = m;
    }
    return rows;
  }

  let shown = null; // the room object last gone to
  let els = new Map(), drawn = null, eyes = null; // row key -> { html, el }
  function paintLog(stick) {
    const log = $(".log"), room = S.rooms.get(S.room);
    if (!log || !room) return;
    if (drawn !== room.id) { els = new Map(); log.replaceChildren(); drawn = room.id; }
    const bottom = stick || log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    if (!room.loaded) return void (log.innerHTML = `<p class="loading">Opening ${esc(room.name)}</p>`);
    const rows = rowsOf(room), next = new Map();
    if (room.more) rows.unshift(["more", `<div class="older"><button class="btn" type="button" data-act="older">Older messages</button></div>`]);
    if (!room.msgs.length && !room.pend.length) rows.push(["none", `<p class="note">${room.line && S.tier !== "council" ? "Ask the Council anything here. Only you and the Council can see it." : room.dm ? `Say something to ${esc(room.name)}. Only the two of you can see it, unless one of you reports a message.` : "No messages yet."}</p>`]);
    let at = null;
    for (const [key, html] of rows) {
      let row = els.get(key);
      if (row?.html !== html) {
        const box = document.createElement("div");
        box.innerHTML = html;
        const el = box.firstElementChild;
        row?.el.remove();
        row = { html, el };
        const end = el.querySelector(".end[data-id]:not([data-id=''])");
        if (end) eyes.observe(end);
      }
      next.set(key, row);
      const want = at ? at.nextSibling : log.firstChild;
      if (want !== row.el) log.insertBefore(row.el, want);
      at = row.el;
    }
    while (at ? at.nextSibling : log.firstChild) (at ? at.nextSibling : log.firstChild).remove();
    els = next;
    if (bottom) log.scrollTop = log.scrollHeight;
    paintJump();
  }
  function paintJump() {
    const log = $(".log"), b = $(".jump"), room = S.rooms.get(S.room);
    if (!log || !b) return;
    const n = room.loaded ? count(room) : 0, far = log.scrollHeight - log.scrollTop - log.clientHeight > 120;
    b.hidden = !far;
    b.textContent = n ? `${n} new ↓` : "Newest ↓";
    $(".allread").hidden = !(n && (!covers(room) || n > 20));
  }
  function paintRooms() {
    const nav = $(".rooms");
    if (!nav) return;
    const all = [...S.rooms.values()], ranks = all.filter((x) => !x.line && !x.dm), rest = all.filter((x) => x.line || x.dm).sort((a, b) => b.last - a.last);
    const button = (x) => { const n = count(x); return `<button type="button" data-room="${esc(x.id)}"${x.id === S.room ? ' aria-current="true"' : ""}>${x.dm ? `<small>${x.blocked ? "Blocked" : "Direct"}</small>` : x.line && S.tier === "council" ? `<small>New member</small>` : ""}<span>${esc(x.name)}</span>${n ? `<span class="badge" aria-label="${n} unread">${n > 99 ? "99+" : n}</span>` : ""}</button>`; };
    const html = ranks.map(button).join("") + (S.writable.length ? `<button type="button" class="new" data-new><span>+ New message</span></button>` : "") + rest.map(button).join("");
    if (nav.dataset.html !== html) { nav.innerHTML = html; nav.dataset.html = html; }
    badge([...S.rooms.values()].reduce((t, x) => t + count(x), S.reports.length));
  }
  // Who a direct conversation is with, and blocking them.
  function paintWho() {
    const el = $(".with"), room = S.rooms.get(S.room), dm = room?.dm;
    el.hidden = !dm;
    $(".compose").hidden = Boolean(dm && room.blocked);
    if (!dm) return;
    const html = room.blocked ? `<span>You've blocked ${esc(room.name)}. Neither of you can send direct messages to the other. Rooms aren't affected.</span><button type="button" data-block="0">Unblock</button>`
      : S.asking === "block" ? `<span>Block ${esc(room.name)}? Neither of you will be able to send the other direct messages.</span><button type="button" data-block="1">Block</button><button type="button" data-block="no">Cancel</button>`
      : `<span>Only you and ${esc(room.name)} can read this, unless one of you reports a message.</span><button type="button" data-block="ask">Block</button>`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  // Reported direct messages, for the Council.
  function paintReports() {
    const el = $(".reports");
    el.hidden = !S.reports.length;
    const when = (at) => `${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time(at)}`;
    const html = `<h3>Reported messages · ${S.reports.length}</h3>${S.reports.map((r) => `<div class="rep"><p class="note small"><b>${esc(r.about)}</b> to <b>${esc(r.by)}</b>, ${esc(when(r.sent))}</p><blockquote>${text(r.t)}</blockquote>${r.note ? `<p class="small">${esc(r.by)}: ${esc(r.note)}</p>` : ""}<div class="row">${r.gone ? `<span class="note small">The message is already gone.</span>` : `<button class="btn" type="button" data-rep="${r.id}" data-remove="1">Remove message</button>`}<button class="btn" type="button" data-rep="${r.id}">${r.gone ? "Done" : "Leave it, done"}</button></div></div>`).join("")}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  function paint(stick) { if (live()) { paintRooms(); paintWho(); paintReports(); paintLog(stick); } }
  const status = (t) => { const el = $(".chatmsg"); if (el) { el.hidden = !t; el.textContent = t ?? ""; } };

  async function go(id) {
    const st = S;
    st.room = id; st.edit = st.asking = st.reporting = null; status(null);
    const room = shown = st.rooms.get(id), box = $(".compose textarea");
    box.value = st.drafts.get(id) ?? ""; size(box);
    box.placeholder = `Message ${room.name}`; box.setAttribute("aria-label", box.placeholder);
    if (room.loaded) room.from = waiting(room)[0]?.id ?? null;
    paint(true);
    if (!room.loaded) {
      try { await load(room); } catch (e) {
        if (live() && st.room === id) $(".log").innerHTML = `<p class="note">${esc(e.message)}</p><button class="btn" type="button" data-act="reload">Try again</button>`;
        return;
      }
      if (!live() || st.room !== id) return;
    }
    paint(true);
    const mark = els.get("new")?.el;
    if (mark) $(".log").scrollTop = mark.offsetTop - 12;
    paintJump();
  }

  // ---------- writing ----------
  const size = (el) => { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`; };
  async function send(room, p) {
    p.err = null; paint(true);
    try {
      const r = await ask("chat.send", { room: room.id, text: p.t, nonce: p.c });
      absorb(room, [r.m]);
      room.pend = room.pend.filter((x) => x !== p);
    } catch (e) { p.err = e.message; }
    paint();
  }
  async function change(op, extra) {
    const room = S.rooms.get(S.room);
    try { const r = await ask(op, extra); absorb(room, [r.m]); S.edit = S.asking = null; status(null); } catch (e) { S.asking = null; status(e.message); }
    paint();
  }

  // ---------- the page ----------
  async function messagesView() {
    const me = session().me;
    if (S?.who !== me.id || S.tier !== me.tier || Date.now() - S.opened > 2 * 60000) {
      if (S?.who !== me.id || !S.rooms.size) loading("Opening messages");
      try { await open(); } catch (e) { return failed(e); }
      if (!live()) return;
    }
    const st = S;
    view.innerHTML = `<h2 class="sr">Messages</h2><div class="panel reports" hidden></div><div class="chat">
      <div class="rooms" role="group" aria-label="Rooms"></div>
      <div class="talk">
        <div class="with" hidden></div>
        <div class="log" role="log" aria-label="Messages" tabindex="0"></div>
        <div class="jumps"><button class="jump" type="button" hidden></button></div>
        <button class="allread" type="button" hidden>Mark all read</button>
        <p class="msg bad chatmsg" role="alert" hidden></p>
        <form class="compose"><textarea rows="1" maxlength="${st.max}" enterkeyhint="send"></textarea><button class="btn main" type="submit">Send</button></form>
      </div></div>
      <label class="rcpt"><input type="checkbox"${st.receipts ? " checked" : ""}> <span><b>Read receipts</b><span class="note small">If you turn them off, no one sees what you've read and you don't see what they've read.</span></span></label>
      <p class="note small">Messages are kept for ${st.keepDays} days on the phone Core Systems runs on. Discord only carries them encrypted. Whoever runs that phone could technically read them.</p>
      <dialog class="pick" aria-label="New message"><input type="search" placeholder="Who to?" aria-label="Find a member"><div class="names"></div><div class="row"><button class="btn" type="button" data-close>Cancel</button></div></dialog>`;
    const log = $(".log"), box = $(".compose textarea"), here = () => st.rooms.get(st.room);
    drawn = null; els = new Map();
    eyes = new IntersectionObserver((list) => {
      if (document.hidden || !live()) return;
      for (const x of list) if (x.isIntersecting) here().seen.add(Number(x.target.dataset.id));
      advance(here()); paintJump();
    }, { root: log });
    // back to this tab: what's on screen now counts
    const look = () => {
      if (!view.isConnected) return document.removeEventListener("visibilitychange", look);
      if (document.hidden) return;
      for (const e of log.querySelectorAll(".end")) { eyes.unobserve(e); if (e.dataset.id) eyes.observe(e); }
      wake?.();
    };
    document.addEventListener("visibilitychange", look);

    $(".rooms").onclick = (e) => { if (e.target.closest("[data-new]")) return pick(); const b = e.target.closest("[data-room]"); if (b && b.dataset.room !== st.room) go(b.dataset.room); };
    log.onscroll = paintJump;
    const dlg = $(".pick"), find = dlg.querySelector("input");
    const names = () => {
      const want = find.value.trim().toLowerCase(), list = st.writable.filter(([, name]) => name.toLowerCase().includes(want)).sort((a, b) => a[1].localeCompare(b[1]));
      dlg.querySelector(".names").innerHTML = list.map(([id, name]) => `<button type="button" data-to="${esc(id)}">${esc(name)}</button>`).join("") || `<p class="note small">No one matches.</p>`;
    };
    const pick = () => { find.value = ""; names(); dlg.showModal(); };
    find.oninput = names;
    find.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const all = dlg.querySelectorAll("[data-to]"); if (all.length === 1) all[0].click(); } };
    dlg.onclick = async (e) => {
      if (e.target === dlg || e.target.closest("[data-close]")) return dlg.close();
      const b = e.target.closest("[data-to]");
      if (!b) return;
      dlg.close();
      const had = [...st.rooms.values()].find((x) => x.dm === b.dataset.to || x.id === `line:${b.dataset.to}`);
      if (had) return go(had.id);
      status(null);
      try { const r = await ask("chat.dm", { to: b.dataset.to }); st.rooms.set(r.room.id, await roomOf(r.room, st.rooms.get(r.room.id))); if (live()) { await go(r.room.id); box.focus(); } } catch (err) { status(err.message); }
    };
    $(".with").onclick = async (e) => {
      const b = e.target.closest("[data-block]"), room = here();
      if (!b) return;
      if (b.dataset.block === "ask" || b.dataset.block === "no") { st.asking = b.dataset.block === "ask" ? "block" : null; return paint(); }
      b.disabled = true;
      try { room.blocked = (await ask("chat.block", { id: room.dm, on: b.dataset.block === "1" })).blocked; st.asking = null; status(null); } catch (err) { b.disabled = false; status(err.message); }
      paint();
    };
    $(".reports").onclick = async (e) => {
      const b = e.target.closest("[data-rep]");
      if (!b) return;
      b.disabled = true;
      try { st.reports = (await ask("chat.report.close", { id: Number(b.dataset.rep), remove: Boolean(b.dataset.remove) })).reports; } catch (err) { b.disabled = false; status(err.message); if (err.status === 404) st.reports = (await ask("chat.reports").catch(() => st)).reports; }
      paint();
    };
    $(".jump").onclick = () => { log.scrollTop = log.scrollHeight; };
    $(".allread").onclick = () => { const r = here(); r.upto = r.last; r.count = 0; r.from = null; st.owed.set(r.id, r.last); paint(true); };
    log.addEventListener("toggle", (e) => { const id = Number(e.target.dataset?.id); if (id) e.target.open ? st.showing.add(id) : st.showing.delete(id); }, true);
    log.onsubmit = async (e) => {
      e.preventDefault();
      if (!e.target.matches(".report")) return saveEdit(e);
      const id = Number(e.target.dataset.id), b = e.target.querySelector("[type=submit]");
      b.disabled = true;
      try { await ask("chat.report", { id, note: e.target.querySelector("input").value }); st.reported.add(id); st.reporting = null; status(null); } catch (err) { b.disabled = false; return status(err.message); }
      paint();
    };
    const saveEdit = (e) => { const t = e.target.querySelector("textarea").value; e.target.querySelector("[type=submit]").disabled = true; change("chat.edit", { id: st.edit, text: t }).then(() => { const b = log.querySelector(".editing [type=submit]"); if (b) b.disabled = false; }); };
    log.onclick = async (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const id = Number(b.dataset.id), room = here(), p = room.pend.find((x) => x.c === b.dataset.c);
      switch (b.dataset.act) {
        case "edit": { st.edit = id; st.asking = null; paint(); const t = log.querySelector(".editing textarea"); size(t); t.focus(); t.setSelectionRange(t.value.length, t.value.length); break; }
        case "unedit": st.edit = null; status(null); paint(); break;
        case "askdel": st.asking = id; paint(); log.querySelector('[data-act="del"]')?.focus(); break;
        case "askreport": st.reporting = id; st.asking = null; paint(); log.querySelector(".report input")?.focus(); break;
        case "unreport": st.reporting = null; status(null); paint(); break;
        case "undel": st.asking = null; paint(); break;
        case "del": b.disabled = true; change("chat.delete", { id }); break;
        case "retry": if (p) send(room, p); break;
        case "drop": room.pend = room.pend.filter((x) => x !== p); paint(); break;
        case "reload": go(st.room); break;
        case "older": {
          b.disabled = true;
          try { await older(room); } catch (err) { b.disabled = false; return status(err.message); }
          if (!live() || here() !== room) return;
          const was = log.scrollHeight - log.scrollTop; // stay on the same message
          paintLog(); log.scrollTop = log.scrollHeight - was;
        }
      }
    };
    box.oninput = () => { st.drafts.set(st.room, box.value); size(box); };
    box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); $(".compose").requestSubmit(); } };
    $(".compose").onsubmit = (e) => {
      e.preventDefault();
      const t = box.value.trim(), room = here();
      if (!t || !room.loaded) return;
      const p = { c: Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join(""), u: st.who, n: me.name, t, at: Date.now() };
      room.pend.push(p); box.value = ""; st.drafts.delete(st.room); size(box); box.focus();
      send(room, p);
    };
    $(".rcpt input").onchange = async (e) => {
      const on = e.target.checked;
      e.target.disabled = true;
      try { await ask("chat.prefs", { receipts: on }); await open(); if (S.rooms.get(S.room) !== shown) await go(S.room); status(null); } catch (err) { e.target.checked = !on; status(err.message); }
      e.target.disabled = false;
      paint();
    };

    const first = go(st.room);
    loop(first);
  }

  // Reads the feed while this page is the one showing.
  let wake = null;
  async function loop(first) {
    await first;
    let bad = 0;
    while (live()) {
      if (document.hidden) { await new Promise((r) => { wake = r; }); wake = null; continue; }
      try {
        if (await readFeed() && live()) {
          if (S.rooms.get(S.room) !== shown) await go(S.room); // the room that was open isn't yours any more
          else paint();
        }
        await payReceipts();
        if (bad) status(null);
        bad = 0;
      } catch (e) { if (++bad === 3) status("New messages aren't coming in right now. Trying again."); }
      if (!live()) return;
      await Promise.race([sleep(1000 * S.every * (bad ? 2 : 0.9 + Math.random() * 0.2)), new Promise((r) => { wake = r; })]);
      wake = null;
    }
  }

  return { messagesView };
}
