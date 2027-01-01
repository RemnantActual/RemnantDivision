// Makes personnel/documents.html from personnel/index.html, so Documents can be added to a home screen as an
// app by itself, with its own name, logo and manifest. Run on each publish (and by hand to try it locally);
// the page isn't kept in the repo.
//   node scripts/personnel-pages.js
"use strict";
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "personnel");
let s = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const swap = (from, to) => {
  if (s.split(from).length !== 2) throw new Error(`personnel/index.html: expected exactly one ${from}`);
  s = s.replace(from, to);
};
swap('<html lang="en">', '<html lang="en" data-home="documents">');
swap("<title>Personnel · Remnant Division</title>", '<title>Documents · Remnant Division</title>\n<meta name="apple-mobile-web-app-title" content="Documents">');
swap('content="Personnel files of Outer Heaven [Remnant Division]. Members sign in with Discord."', 'content="Documents of Outer Heaven [Remnant Division]. Members sign in with Discord."');
swap('href="manifest.webmanifest"', 'href="documents.webmanifest"');
swap("../icons/pages/personnel-192.png", "../icons/pages/documents-192.png");
swap("../icons/pages/personnel-180.png?v=2", "../icons/pages/documents-180.png");
swap('href="documents.html"', 'href="#documents"');
// every other tab is Personnel's own page; signing in stays here (app.js brings you back)
s = s.replace(/<a href="#(?!signin|documents)([a-z]+)" data-r=/g, '<a href="./#$1" data-r=');
if (!fs.existsSync(path.join(dir, "documents.webmanifest"))) throw new Error("personnel/documents.webmanifest is missing");
fs.writeFileSync(path.join(dir, "documents.html"), s);
console.log("Personnel page made: documents.html.");
