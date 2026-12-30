// Signs in (personnel/connect.js), asks Core Systems for the key, then fetches, opens and starts the sealed file in this page.
// The key is only ever in memory: reloading the page asks for it again.
const pw = await import("../personnel/connect.js");
const $ = (id) => document.getElementById(id), go = $("go");
const build = await fetch("build.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
let sealed = null; // kept after a failed try, so it isn't fetched twice

function show() {
  const s = pw.session();
  $("who").textContent = s ? `Signed in${s.me?.name ? ` as ${s.me.name}` : ""}.` : "Sealed. Sign in to go in.";
  go.textContent = s ? "Enter" : "Log in with Discord";
}
function say(text, bad = false) { const m = $("msg"); m.hidden = !text; m.textContent = text; m.classList.toggle("bad", bad); }
function progress(k) { const b = $("bar"); b.hidden = k == null; if (k != null) { b.firstElementChild.style.width = `${k * 100}%`; b.setAttribute("aria-valuenow", Math.round(k * 100)); } }

async function download() {
  if (sealed) return sealed;
  const r = await fetch(`facility.bin?v=${build.v}`);
  if (!r.ok) throw new Error("The file didn't load. Try again.");
  const out = new Uint8Array(build.size), reader = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > out.length) throw new Error("The file has changed. Reload the page.");
    out.set(value, n); n += value.length; progress(n / out.length);
  }
  if (n !== out.length) throw new Error("The download stopped partway. Try again.");
  return (sealed = out);
}
async function unseal(bytes, key) {
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, k, bytes.subarray(12)); } catch { throw new Error("The key doesn't fit this file. Tell the Council."); }
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

go.addEventListener("click", async () => {
  if (!pw.session()) return pw.login();
  go.disabled = true; say("Checking your file.");
  try {
    if (!build) throw new Error("The facility isn't open yet.");
    const { key, character, stun } = await pw.ask("facility.open");
    say("Loading."); progress(0);
    const bytes = await download();
    say("Opening.");
    const html = await unseal(bytes, key);
    window.PLAYER = character ?? {};
    window.CREATOR_URL = new URL("../creator/", import.meta.url).href;
    // playing together: the game asks Core Systems for open rooms, and it passes the two games each other's address
    window.ROOMS = { name: pw.session()?.me?.name ?? "", stun: stun ?? [], build: build.v, ask: (op, extra) => pw.ask(`facility.${op}`, extra) };
    window.TOUCH = matchMedia("(pointer: coarse)").matches;
    document.open(); document.write(html); document.close(); // the same page and address, so it can still reach the creator's files
  } catch (e) {
    progress(null); go.disabled = false; show();
    // a Core Systems from before this page doesn't know the question
    say(e.status === 400 ? "The facility isn't open yet." : e.message || "That didn't work. Try again.", true);
  }
});
if (build) $("size").textContent = `About ${Math.round(build.size / 1048576)} MB to load. Headphones help.`;
show();
