// PDFs on the page, with Mozilla's pdf.js from vendor/, which is only loaded when there's a PDF to read.
// Nothing inside a PDF can run or reach out: no scripts, no links, no forms.
import { h, whenNear } from "./docview.js?v=1";

const at = (p) => new URL(`./vendor/pdfjs/${p}`, import.meta.url).href;
let lib = null;
export async function openPdf(bytes, fontNames = false) {
  lib ??= import("./vendor/pdfjs/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = at("pdf.worker.min.mjs"); return m; }).catch((e) => { lib = null; throw e; });
  const pdfjs = await lib;
  return { pdfjs, doc: await pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl: at("standard_fonts/"), wasmUrl: at("wasm/"), cMapUrl: at("cmaps/"), cMapPacked: true, iccUrl: at("iccs/"), isEvalSupported: false, enableXfa: false, fontExtraProperties: fontNames }).promise };
}

// A reader for box: pages drawn as they come near, and letters you can select.
export async function readPdf(box, bytes, name) {
  const { pdfjs, doc } = await openPdf(bytes);
  let zoom = 1, turn = 0;
  const pages = h("div", { class: "pdfpages", tabindex: "0", role: "document", "aria-label": name }), size = h("span", { class: "note small" });
  const go = (d) => { zoom = Math.max(0.5, Math.min(4, d ? Math.round((zoom + d) * 4) / 4 : 1)); draw(); };
  box.replaceChildren(h("div", { class: "pdfbar row" }, h("span", { class: "note small" }, `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`), h("button", { type: "button", class: "btn sm", "aria-label": "Smaller", on: { click: () => go(-0.25) } }, "−"), size, h("button", { type: "button", class: "btn sm", "aria-label": "Bigger", on: { click: () => go(0.25) } }, "+")), pages);
  const first = (await doc.getPage(1)).getViewport({ scale: 1 });
  async function draw() {
    const now = ++turn, width = Math.max(200, pages.clientWidth - 2) * zoom;
    size.textContent = `${Math.round(zoom * 100)}%`;
    const where = pages.scrollHeight ? pages.scrollTop / pages.scrollHeight : 0;
    pages.replaceChildren(...Array.from({ length: doc.numPages }, (_, i) => {
      const el = h("div", { class: "pdfpage", style: `width:${width}px;height:${(width * first.height) / first.width}px` });
      whenNear(el, async () => {
        const page = await doc.getPage(i + 1);
        if (now !== turn) return;
        const v = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width }), k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(12e6 / (v.width * v.height)));
        el.style.height = `${v.height}px`;
        const cv = h("canvas", { width: Math.round(v.width * k), height: Math.round(v.height * k), "aria-hidden": "true" }), text = h("div", { class: "pdftext", style: `--scale-factor:${v.scale};--total-scale-factor:${v.scale}` });
        await page.render({ canvas: cv, viewport: v, transform: [k, 0, 0, k, 0, 0] }).promise;
        if (now !== turn) return;
        el.replaceChildren(cv, text);
        new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: v }).render().catch(() => {});
      });
      return el;
    }));
    pages.scrollTop = where * pages.scrollHeight;
  }
  await draw();
  let w = pages.clientWidth, wait = null;
  new ResizeObserver(() => { if (Math.abs(pages.clientWidth - w) < 24) return; w = pages.clientWidth; clearTimeout(wait); wait = setTimeout(draw, 200); }).observe(pages);
}
