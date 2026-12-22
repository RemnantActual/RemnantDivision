// The Remnant Division bar. Each section loads this at the end of its page:
//   <script src="../hub/hub.js" data-section="board"></script>
// It adds the bar at the top with a link to every section, the current one marked. The board's own
// pages (Notices, War, Projects, ...) are in the bar too, so the whole site has one menu.
(() => {
  const me = document.currentScript;
  const root = new URL("..", me.src).href; // the site's top folder
  const here = me.dataset.section || "";
  // [id, name, path, starts a new group, other pages it also stands for]
  const SECTIONS = [
    ["board", "Notices", "board/"],
    // Each board tab has its own page, so it can be added to a home screen as an app by itself.
    ["war", "War", "board/war.html"],
    ["projects", "Projects", "board/projects.html"],
    ["songs", "Song of the Day", "board/songs.html"],
    ["game", "Null Route", "board/nullroute.html"],
    ["ccn", "CCN", "ccn/", true],
    ["oris", "ORIS", "oris/"],
    ["detective", "Detective Board", "detective/"],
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
    : /^#project(s|-\d+)$/.test(h) ? "projects" : /^#lore(-\d+)?$/.test(h) ? "lore" : "board";
  const mark = () => {
    const now = here === "board" ? boardPage(location.hash)
      : here === "construction" ? (new URLSearchParams(location.search).get("s") || "").trim().toLowerCase() : here; // that page stands in for the section it names
    let on = null;
    for (const a of nav.children) {
      const is = a.dataset.s === now || (a.dataset.also || "").split(" ").includes(now);
      if (is) { a.setAttribute("aria-current", "page"); on = a; } else a.removeAttribute("aria-current");
    }
    // On a phone the row slides sideways: bring the open one into view without moving the page.
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
  };
  for (const [id, name, path, group, also] of SECTIONS) {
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
  if (["board", "home", "canon", "construction", "personnel"].includes(here)) bar.classList.add("rd-sticky");
  if (here === "canon") document.documentElement.classList.add("rd-canon");
  if (me.dataset.app != null) {
    document.documentElement.classList.add("rd-app");
    const s = document.createElement("style");
    s.textContent = me.dataset.app || "body{position:relative;margin-top:38px!important;height:calc(100% - 38px)!important;min-height:0!important}";
    document.head.append(s);
  }
  document.body.prepend(bar);
  mark();
  addEventListener("hashchange", mark);
  // The bar's stylesheet and fonts may still be loading on the first mark, so place the row again once they are.
  addEventListener("load", mark, { once: true });
  document.fonts?.ready.then(mark);
})();
