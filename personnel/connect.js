// Personnel for other pages of the site (the Detective board): the same Discord sign-in as Personnel
// (pw-session in this browser) and the same sealed mailbox to Core Systems. Nothing here is a secret.
//   const pw = await import("../personnel/connect.js");
//   pw.session()        -> { pass, exp, me } | null
//   pw.login()          off to Personnel to log in with Discord, then back to this page
//   await pw.ask(op, extra)   one request, as Personnel's own page makes it
//   await pw.form()     the intake form (its questions), cached like Personnel's page does
import config from "./config.js";
import { mailbox } from "./mailbox.js";

const SESSION = "pw-session", FORM = "pw-form", RETURN = "pw-return";
const here = new URL("./", import.meta.url).href;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };

export function session() {
  const s = read(SESSION);
  return s && s.exp > Date.now() && s.pass ? s : null;
}

export function login() {
  try { sessionStorage.setItem(RETURN, location.pathname + location.search + location.hash); } catch { /* blocked */ }
  location.href = here + "#login";
}

let mb = null;
async function box(fresh = false) {
  if (mb && !fresh) return mb;
  const cfg = { ...config };
  try {
    const h = await (await fetch(`${here}hook.json?t=${Date.now()}`, { cache: "no-store" })).json();
    if (/^\d{15,25}\/[\w-]{20,}$/.test(h?.webhook ?? "")) cfg.webhook = h.webhook;
  } catch { /* config.js's address */ }
  return (mb = mailbox(cfg));
}

export async function ask(op, extra = {}) {
  const s = session();
  if (!s) { const e = new Error("Log in with Discord first."); e.status = 401; throw e; }
  const req = { op, pass: s.pass, ...extra };
  try {
    try { return await (await box()).ask(req); } catch (e) { if (e.status !== 503) throw e; return await (await box(true)).ask(req); }
  } catch (e) {
    if (e.status === 401) { try { localStorage.removeItem(SESSION); } catch { /* blocked */ } }
    throw e;
  }
}

export async function form() {
  const f = read(FORM);
  if (f?.steps) return f;
  const r = await ask("form");
  try { localStorage.setItem(FORM, JSON.stringify(r)); } catch { /* full */ }
  return r;
}

// The form's questions as plain fields, in order: [{ id, label, kind: "text" | "multiline" | "date" }].
// Agreements and the signature aren't answers about the person, so they're left out.
export function questions(f) {
  return f.steps
    .filter((s) => !Array.isArray(s.articles) && s.id !== "sign")
    .flatMap((s) => (s.fields ?? []).filter((x) => x.type !== "initials").map((x) => ({
      id: x.id, label: String(x.label).replace(/ \(optional\)$/, "").slice(0, 60),
      kind: x.type === "paragraph" ? "multiline" : x.type === "date" ? "date" : "text"
    })));
}
