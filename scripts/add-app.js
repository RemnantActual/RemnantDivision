// Links a section's manifest and home-screen icon from every page in its folder that doesn't link one yet,
// so the section can be added to a home screen as an app. Used on the CCN section, which is built fresh
// from the CCN repo on each publish (its manifest and icons come from ccn-app/).
//   node scripts/add-app.js <folder> <name on a home screen>
"use strict";
const fs = require("fs");
const path = require("path");
const [dir, name] = process.argv.slice(2);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
for (const f of ["manifest.webmanifest", "icons/apple-touch-icon.png"]) {
  if (!fs.existsSync(path.join(dir, f))) throw new Error(`${dir}/${f} is missing`);
}
let n = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".html")) {
      let s = fs.readFileSync(p, "utf8");
      if (s.includes('rel="manifest"')) continue;
      const rel = (f) => path.relative(path.dirname(p), path.join(dir, f)).split(path.sep).join("/");
      const i = s.indexOf("</head>");
      if (i < 0) continue;
      s = s.slice(0, i) + `<link rel="manifest" href="${rel("manifest.webmanifest")}">\n<link rel="apple-touch-icon" href="${rel("icons/apple-touch-icon.png")}?v=2">\n<meta name="apple-mobile-web-app-title" content="${esc(name)}">\n` + s.slice(i);
      fs.writeFileSync(p, s);
      n++;
    }
  }
})(dir);
console.log(`App links added to ${n} pages in ${dir}.`);
