// Adds the Remnant Division bar (hub/hub.js) to every page in a folder that doesn't have it yet.
// Used on the CCN section, which is built fresh from the CCN repo on each publish.
//   node scripts/add-bar.js <folder> <section>
"use strict";
const fs = require("fs");
const path = require("path");
const [dir, section] = process.argv.slice(2);
const top = path.resolve(dir, "..");
let n = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".html")) {
      let s = fs.readFileSync(p, "utf8");
      if (s.includes("hub/hub.js")) continue;
      const rel = path.relative(path.dirname(p), path.join(top, "hub/hub.js")).split(path.sep).join("/");
      const i = s.lastIndexOf("</body>");
      if (i < 0) continue;
      s = s.slice(0, i) + `<script src="${rel}" data-section="${section}"></script>\n` + s.slice(i);
      fs.writeFileSync(p, s);
      n++;
    }
  }
})(dir);
console.log(`Bar added to ${n} pages in ${dir}.`);
