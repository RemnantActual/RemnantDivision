// The Remnant Division bar. Each section loads this at the end of its page:
//   <script src="../hub/hub.js" data-section="board"></script>
// It adds the bar at the top with a link to every section, the current one marked.
(() => {
  const me = document.currentScript;
  const root = new URL("..", me.src).href; // the site's top folder
  const here = me.dataset.section || "";
  const SECTIONS = [
    ["board", "Board", "board/"],
    ["war", "War", "board/#war"],
    ["ccn", "CCN", "ccn/"],
    ["oris", "ORIS", "oris/"],
    ["detective", "Detective Board", "detective/"],
    ["canon", "Canon", "canon/"],
    ["warmap", "War Map", "building.html"],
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
  const mark = () => {
    const war = /^#war(\/.*)?$/.test(location.hash);
    for (const a of nav.children) a.toggleAttribute("aria-current", a.dataset.s === (here === "board" && war ? "war" : here));
  };
  for (const [id, name, path] of SECTIONS) {
    const a = document.createElement("a");
    a.dataset.s = id; a.href = root + path; a.textContent = name;
    nav.append(a);
  }
  const me2 = document.createElement("a");
  me2.className = "rd-ext"; me2.href = "https://remnantactual.github.io/"; me2.textContent = "Remnant Actual";
  nav.append(me2);
  mark();
  addEventListener("hashchange", mark);
  if (me.dataset.app != null) {
    document.documentElement.classList.add("rd-app");
    const s = document.createElement("style");
    s.textContent = me.dataset.app || "body{position:relative;margin-top:38px!important;height:calc(100% - 38px)!important;min-height:0!important}";
    document.head.append(s);
  }
  document.body.prepend(bar);
  nav.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
})();
