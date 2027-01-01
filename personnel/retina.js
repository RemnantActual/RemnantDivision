// The retinal scan on a member's file.
// The picture comes sealed from Core Systems, only to the member and the Council, and is kept while the page is open.
import { MailboxError } from "./mailbox.js?v=3";

const MAX = 3 * 1024 * 1024, SIDE = 4096;
const cache = new Map(); // `${id}:${at}` -> blob address

export function retina({ ask, say }) {
  async function picture(id, at) {
    const key = `${id}:${at}`;
    if (!cache.has(key)) {
      const { bytes } = await ask("scan", { id });
      cache.set(key, URL.createObjectURL(new Blob([bytes], { type: bytes[0] === 0xff ? "image/jpeg" : "image/webp" })));
    }
    const img = new Image();
    img.alt = "Retinal scan"; img.src = cache.get(key);
    await img.decode();
    return img;
  }

  // The bytes to send, at the picture's own size. A WebP goes as it is; anything else is redrawn, upright.
  async function bytesOf(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error("That isn't a picture this browser can open."); }
    if (file.type === "image/webp" && file.size <= MAX) return new Uint8Array(await file.arrayBuffer());
    const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const g = cv.getContext("2d");
    g.fillRect(0, 0, cv.width, cv.height); // black behind a cut-out
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    for (const q of [0.95, 0.9, 0.8]) for (const type of ["image/webp", "image/jpeg"]) {
      const b = await new Promise((r) => cv.toBlob(r, type, q));
      if (b?.type === type && b.size <= MAX) return new Uint8Array(await b.arrayBuffer());
    }
    throw new Error("That picture is over 3 MB. Try a smaller one.");
  }

  // On a file. own: it's yours. canChange: you may put one on (your own, or the Council).
  async function box(el, { id, scan, own, canChange }) {
    const again = (s) => box(el, { id, scan: s, own, canChange });
    el.innerHTML = `<h3>Retinal scan <span class="note small">seen by ${own ? "you" : "them"} and the Council only</span></h3>
      ${scan ? `<button class="retina busy" type="button" aria-label="Retinal scan, make it bigger" aria-expanded="false"><i></i></button><p class="note small" data-line role="status">Reading the scan</p>` : `<p class="note small">None on file.</p>`}
      ${canChange ? `<div class="row"><label class="btn sm">${scan ? "Replace" : "Add a scan"}<input class="sr" type="file" accept="image/*"></label>${scan ? `<button class="btn sm" type="button" data-off>Remove</button>` : ""}</div>` : ""}`;
    const pick = el.querySelector("input"), off = el.querySelector("[data-off]");
    if (pick) pick.onchange = async () => {
      if (!pick.files[0]) return;
      pick.disabled = true; say(el, "Putting it on file.", true);
      try { again((await ask(own ? "scan.save" : "council.scan.save", own ? {} : { id }, await bytesOf(pick.files[0]))).scan); }
      catch (err) { pick.disabled = false; pick.value = ""; say(el, err.message, false); }
    };
    if (off) off.onclick = async () => {
      if (!off.dataset.sure) { off.dataset.sure = "1"; off.textContent = "Remove for good?"; return; }
      off.disabled = true;
      try { await ask(own ? "scan.remove" : "council.scan.remove", own ? {} : { id }); again(null); } catch (err) { off.disabled = false; say(el, err.message, false); }
    };
    if (!scan) return;
    const ring = el.querySelector(".retina"), line = el.querySelector("[data-line]");
    ring.onclick = () => ring.setAttribute("aria-expanded", String(ring.classList.toggle("big")));
    try {
      const img = await picture(id, scan.at);
      ring.prepend(img); ring.classList.remove("busy");
      line.textContent = `On file since ${new Date(scan.at).toLocaleDateString()} · ${img.naturalWidth} × ${img.naturalHeight}`;
    } catch (e) { ring.remove(); line.textContent = e instanceof MailboxError ? e.message : "The scan couldn't be shown."; }
  }

  return { box };
}
