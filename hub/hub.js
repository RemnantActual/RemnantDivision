// The Remnant Division bar. Each section loads this at the end of its page:
//   <script src="../hub/hub.js" data-section="board"></script>
// It adds the bar at the top with a link to every section, the current one marked. The board's own
// pages (Notices, War, Projects, ...) are in the bar too, so the whole site has one menu.
(() => {
  const me = document.currentScript;
  const root = new URL("..", me.src).href; // the site's top folder
  const here = me.dataset.section || "";
  // [id, name, path, starts a new group, other pages it also stands for, the item it's under]
  // One that's under another item isn't in the bar: that item is marked while it's open. It stays in this list so
  // the Council can still take it offline.
  const SECTIONS = [
    ["board", "Notices", "board/"],
    // Each board tab has its own page, so it can be added to a home screen as an app by itself.
    ["projects", "Projects", "board/projects.html"],
    ["roadmap", "Roadmap", "roadmap/", false, null, "projects"], // the year, season by season: linked from Home and Projects
    ["tools", "Tools", "board/tools.html"], // finished tools: ORIS, the Detective Board, and projects marked done as tools
    ["games", "Games", "board/games.html"],
    ["songs", "Song of the Day", "board/songs.html"],
    ["war", "War", "board/war.html", false, null, "games"],
    ["game", "Null Route", "board/nullroute.html", false, null, "games"],
    ["ccn", "CCN", "ccn/", true],
    ["oris", "ORIS", "oris/", false, null, "tools"],
    ["detective", "Detective Board", "detective/", false, null, "tools"],
    ["creator", "Character Creator", "creator/", false, null, "tools"],
    ["leaveby", "Leave-By Calculator", "leaveby/", false, null, "tools"],
    ["nightwatch", "Night Watch", "nightwatch/", false, null, "tools"],
    ["facility", "Facility", "facility/", false, null, "games"],
    // Lore and Canon are one item: the board's Lore entries (board/lore.html) and the Canon reference link to each other.
    ["canon", "Lore", "canon/", false, ["lore"]],
    // Members' files, the roster and the intake form: signed in with Discord, through Core Systems (personnel/).
    ["personnel", "Personnel", "personnel/"],
  ];
  if (!document.querySelector('link[href$="hub/hub.css"]')) {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = root + "hub/hub.css";
    document.head.append(css);
  }
  const bar = document.createElement("div");
  bar.className = "rd-bar";
  bar.innerHTML = `<a class="rd-home" href="${root}"><img src="${root}uplink.png" alt=""><span><i>//</i> Remnant Division</span></a><nav aria-label="Remnant Division"></nav>`;
  const nav = bar.querySelector("nav");
  // On the board, the open page comes from the address, the same way the board picks it: a tab's own
  // page (war.html, ...) says which it is in <html data-tab>, and an address after the "#" can change it.
  const pageTab = document.documentElement.dataset.tab;
  const boardPage = (h) => h === "" || h === "#" ? pageTab || "board" : h === "#songs" ? "songs" : /^#war(\/.*)?$/.test(h) ? "war" : h === "#nullroute" ? "game"
    : h === "#tools" ? "tools" : h === "#games" ? "games" : window.rdIsTool?.(h) ? "tools" // a finished tool's post: the board knows which are
    : /^#project(s|-\d+)$/.test(h) ? "projects" : /^#lore(-\d+)?$/.test(h) ? "lore" : "board";
  const current = () => here === "board" ? boardPage(location.hash)
    : here === "construction" ? (new URLSearchParams(location.search).get("s") || "").trim().toLowerCase() : here; // that page stands in for the section it names
  const mark = () => {
    const open = current(), now = SECTIONS.find((s) => s[0] === open)?.[5] ?? open;
    let on = null;
    for (const a of nav.children) {
      const is = a.dataset.s === now || (a.dataset.also || "").split(" ").includes(now);
      if (is) { a.setAttribute("aria-current", "page"); on = a; } else a.removeAttribute("aria-current");
    }
    // On a phone the row slides sideways: bring the open one into view without moving the page.
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
  };
  for (const [id, name, path, group, also, under] of SECTIONS) {
    if (under) continue;
    const a = document.createElement("a");
    a.dataset.s = id; a.textContent = name;
    if (also) a.dataset.also = also.join(" ");
    // On the board's own Notices page, "Notices" is "#", so it only switches back instead of reloading.
    a.href = here === "board" && !pageTab && id === "board" ? "#" : root + path;
    if (group) a.className = "rd-group";
    nav.append(a);
  }
  // Links that leave the site, marked with an arrow.
  for (const [name, href, group] of [["Discord", "https://discord.gg/By6V7quSFK", true], ["Remnant Actual", "https://remnantactual.github.io/"]]) {
    const a = document.createElement("a");
    a.className = group ? "rd-ext rd-group" : "rd-ext"; a.href = href; a.textContent = name;
    nav.append(a);
  }
  // Pinned to the top on these sections. iPhone Safari blurs and dims whatever sits under the clock, but not a pinned solid bar.
  // CCN is left out: its pages come from another repository and may have pinned headers of their own.
  if (["board", "home", "canon", "construction", "personnel", "leaveby", "roadmap", "404"].includes(here)) bar.classList.add("rd-sticky");
  if (here === "canon") document.documentElement.classList.add("rd-canon");
  if (me.dataset.app != null) {
    document.documentElement.classList.add("rd-app");
    const s = document.createElement("style");
    s.textContent = me.dataset.app || "body{position:relative;margin-top:38px!important;height:calc(100% - 38px)!important;min-height:0!important}";
    document.head.append(s);
  }
  document.body.prepend(bar);

  // A small file the site's job saves, or null when there's no answer.
  const data = (name) => fetch(root + "board/data/" + name, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const store = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); return true; } catch { return false; } };
  const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

  // Offline sections: the Council can take one off the site for a while (board/data/sections.json, from the open
  // "Sections offline" issue). Its page says so instead of opening, the bar and the home page leave it out. Only the
  // page closes: the war goes on, and a file's own address still answers. Notices and Personnel always stay on:
  // the switch and the sign-in are there.
  const OFF = "rd-offline", FIXED = ["board", "personnel"];
  let offline = [];
  const council = () => { try { return JSON.parse(localStorage.getItem("pw-session"))?.me?.tier === "council"; } catch { return false; } };
  const inside = new Set(); // sections the Council opened anyway, on this page
  function gate() {
    const now = current();
    const at = here === "construction" ? null : SECTIONS.find((s) => s[0] === now || s[4]?.includes(now));
    const off = at && offline.includes(at[0]) && !inside.has(at[0]);
    document.querySelector(".rd-offline")?.remove();
    document.documentElement.classList.toggle("rd-off", Boolean(off));
    if (!off) return;
    const box = document.createElement("main");
    box.className = "rd-offline";
    box.innerHTML = `<div><p class="rd-k">// Remnant Division</p><h1></h1><p class="rd-s">Section offline</p><p>The Council has taken this section offline for now. Check back later, or watch Notices and Discord for when it's back.</p>
      <p class="rd-go"><a href="${root}">Back to Division Net</a><a href="${root}board/">Notices</a></p></div>`;
    box.querySelector("h1").textContent = at[1];
    if (council()) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = "Open it anyway (Council)";
      b.onclick = () => { inside.add(at[0]); gate(); dispatchEvent(new Event("resize")); }; // the page was hidden: let it measure itself
      box.querySelector(".rd-go").append(b);
    }
    bar.after(box);
  }
  function setOffline(list) {
    offline = list.filter((id) => !FIXED.includes(id));
    const mine = (id) => offline.includes(id);
    // Off the bar altogether, for everyone. The line before a group goes to the first of its items still showing.
    let line = false;
    for (const a of nav.children) {
      if (a.dataset.s) a.hidden = mine(a.dataset.s);
      a.dataset.line ??= a.classList.contains("rd-group") ? "1" : "";
      line ||= a.dataset.line === "1";
      if (!a.hidden) { a.classList.toggle("rd-group", line); line = false; }
    }
    if (here === "home") for (const a of document.querySelectorAll("main a.panel")) {
      const s = SECTIONS.find((x) => root + x[2] === a.href);
      a.hidden = Boolean(s && mine(s[0])); // its card goes too
    }
    // The cards on Tools and Games
    if (here === "board") for (const a of document.querySelectorAll("a[data-section]")) {
      a.classList.toggle("rd-down", mine(a.dataset.section));
      const go = a.querySelector(".go");
      if (go) go.textContent = mine(a.dataset.section) ? "Offline" : "Open";
    }
    gate();
  }
  const words = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  setOffline((stored(OFF) ?? "").split(",").filter(Boolean)); // as it was at the last visit, so a closed page doesn't flash open
  async function checkOffline() {
    const got = await data("sections.json");
    if (!got) return; // no answer: stay as it is
    const list = words(got.offline), was = document.documentElement.classList.contains("rd-off");
    const saved = store(OFF, list.join(","));
    setOffline(list);
    // Back online while it's open here: start the page afresh, as it was hidden while it loaded.
    if (was && saved && !document.documentElement.classList.contains("rd-off")) location.reload();
  }
  checkOffline();
  addEventListener("hashchange", gate);

  // Skins: how the whole site is dressed, for everyone. The Council picks the one that's on (the newest open "Front: ..."
  // issue, which tick.js saves as board/data/skin.json). The three factions are skins too, but they only colour the
  // board, which does that itself, so they aren't here. To add one, see "Adding a skin" in the README.
  // greet: [heading, line] on the home page. boot: the boot screen's last line. snow: the layer behind
  // the page. lights: the strip under the bar.
  const SKINS = [
    { id: "christmas", css: "hub/skins/christmas.css", greet: ["Merry Christmas, Outer Heaven", "From Remnant Actual"], boot: "MERRY CHRISTMAS, OPERATOR.", snow: true, lights: true },
    { id: "takeover", css: "hub/skins/takeover.css", greet: ["This network is ours now", "The Automaton Botnet // Operators, take it back"], boot: "OPERATOR NOT RECOGNIZED.", snow: true, lights: true },
    { id: "infestation", css: "hub/skins/infestation.css", greet: ["Infestation on every deck", "Something is in the walls. Stay in the light"], boot: "MIND THE WALLS, OPERATOR.", snow: true, lights: true },
    { id: "newyear", css: "hub/skins/newyear.css", greet: ["Happy New Year, Outer Heaven", "From Remnant Actual"], boot: "HAPPY NEW YEAR, OPERATOR.", snow: true, lights: true },
    { id: "blackout", css: "hub/skins/blackout.css", greet: ["Running on reserve power", "Some of the lights are out. We are not"], boot: "RESERVE POWER ONLY, OPERATOR.", snow: true, lights: true },
  ];
  const html = document.documentElement;
  html.dataset.rd = here;
  let skin = null, worn = []; // the skin that's on, and what it added to the page
  function wear(id) {
    const next = SKINS.find((s) => s.id === id) ?? null;
    if (next === skin) return;
    for (const el of worn) el.remove();
    worn = [];
    delete html.dataset.skin;
    skin = window.rdSkin = next; // the home page's boot screen reads its line from here
    if (!next) return;
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = root + next.css;
    // Everything goes in once its styles are here, so nothing flashes unstyled.
    css.onload = () => {
      if (skin !== next) return; // changed again while this loaded
      html.dataset.skin = next.id;
      if (me.dataset.app != null) return; // ORIS and the Detective Board are tools: only the bar changes there
      const add = (cls, to, first) => { const d = document.createElement("div"); d.className = cls; to[first ? "prepend" : "append"](d); worn.push(d); return d; };
      if (next.snow) add("rd-snow", document.body).ariaHidden = "true";
      // Lore has a search bar pinned right under this one, and the other two have a hazard stripe there
      if (next.lights && !["canon", "personnel", "construction"].includes(here)) add("rd-lights", bar).ariaHidden = "true";
      const main = here === "home" && next.greet && document.querySelector("main");
      if (main) for (const [k, text] of next.greet.entries()) {
        const box = k ? main.querySelector(".rd-greet") : add("rd-greet panel", main, true);
        box.append(Object.assign(document.createElement(k ? "p" : "h2"), { textContent: text }));
      }
    };
    worn.push(css);
    document.head.append(css);
  }
  // ?skin=christmas (or none) shows one to this visitor only, on this page only. It isn't remembered.
  const preview = new URLSearchParams(location.search).get("skin")?.toLowerCase();
  let checkSkin = () => {};
  if (preview === "none" || SKINS.some((s) => s.id === preview)) wear(preview);
  else {
    const LAST = "rd-skin"; // the skin at the last visit, put on straight away so the page doesn't change as it opens
    wear(stored(LAST));
    checkSkin = async () => {
      const got = await data("skin.json");
      if (!got) return; // no answer: stay as it is
      wear(got.skin ?? null);
      store(LAST, skin?.id);
    };
    checkSkin();
  }
  // An installed app can stay open for days: look again when it's brought back.
  let asked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || Date.now() - asked < 60000) return;
    asked = Date.now();
    checkOffline(); checkSkin();
  });

  mark();
  addEventListener("hashchange", mark);
  addEventListener("rd-tab", () => { mark(); gate(); }); // the board found out which tab a post is on
  // The bar's stylesheet and fonts may still be loading on the first mark, so place the row again once they are.
  addEventListener("load", mark, { once: true });
  document.fonts?.ready.then(mark);
})();
