// node board/scripts/tick.test.js
"use strict";
const assert = require("assert");
const { skinOf } = require("./tick");
const post = (title, body, created_at) => ({ title, body, created_at });
const bots = post("Front: Automatons", "<!-- front: automatons -->\nx", "2026-12-20T00:00:00Z");
assert.equal(skinOf([]), null);
assert.equal(skinOf([post("Frontline report", "<!-- front: automatons -->", "2026-12-25T00:00:00Z")]), null, "only Front posts count");
assert.equal(skinOf([post("Order: Hold", "<!-- front: automatons -->", "2026-12-25T00:00:00Z")]), null, "an order isn't the skin");
assert.equal(skinOf([bots]), "automatons");
const xmas = post("Front: Christmas", "<!-- front: christmas -->\nx", "2026-12-24T00:00:00Z");
assert.equal(skinOf([bots, xmas]), "christmas", "the newest wins, whatever order GitHub lists them in");
assert.equal(skinOf([post("Front: Christmas", null, "2026-12-24T00:00:00Z"), bots]), "christmas", "its title is enough");
assert.equal(skinOf([post("Front", "", "2026-12-24T00:00:00Z"), bots]), null, "a Front that names nothing is no skin");
console.log("tick: ok");
