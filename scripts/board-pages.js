// Makes a page of its own for each board tab (war.html, projects.html, ...) from board/index.html,
// so each tab can be added to a home screen as an app by itself, with its own name, logo and manifest.
// The pages are copies in the same folder, so every path in the board works unchanged. Run on each
// publish (and by hand to try them locally); the pages aren't kept in the repo.
//   node scripts/board-pages.js
"use strict";
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "board");
// [file, tab (as the board names it), name on a home screen, page title]
const PAGES = [
  ["war", "war", "War", "War"],
  ["projects", "projects", "Projects", "Projects"],
  ["tools", "tools", "Tools", "Tools"],
  ["games", "games", "Games", "Games"],
  ["songs", "songs", "Song of the Day", "Song of the Day"],
  ["lore", "lore", "Lore", "Lore"],
  ["nullroute", "game", "Null Route", "Null Route"],
];
const src = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const swap = (s, from, to) => {
  if (s.split(from).length !== 2) throw new Error(`board/index.html: expected exactly one ${from}`);
  return s.replace(from, to);
};
for (const [file, tab, app, title] of PAGES) {
  let s = src;
  s = swap(s, '<html lang="en">', `<html lang="en" data-tab="${tab}">`);
  s = swap(s, '<link rel="manifest" href="manifest.webmanifest">', `<link rel="manifest" href="${file}.webmanifest">`);
  s = swap(s, '<link rel="icon" href="uplink.png?v=2">', `<link rel="icon" href="../icons/pages/${file}-192.png">`);
  s = swap(s, '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png?v=5">', `<link rel="apple-touch-icon" href="../icons/pages/${file}-180.png?v=2">`);
  s = swap(s, '<meta name="apple-mobile-web-app-title" content="Outer Heaven">', `<meta name="apple-mobile-web-app-title" content="${app}">`);
  s = swap(s, "<title>Outer Heaven · Notices</title>", `<title>Outer Heaven · ${title}</title>`);
  s = swap(s, '<meta property="og:title" content="Outer Heaven · Notices">', `<meta property="og:title" content="Outer Heaven · ${title}">`);
  if (!fs.existsSync(path.join(dir, `${file}.webmanifest`))) throw new Error(`board/${file}.webmanifest is missing`);
  fs.writeFileSync(path.join(dir, `${file}.html`), s);
}
console.log(`Board pages made: ${PAGES.map(([f]) => f + ".html").join(", ")}.`);
