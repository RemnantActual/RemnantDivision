// The page's half of the personnel mailbox (Core Systems: bot/src/lib/personnel/seal.js and mailbox.js).
// Each request is sealed to Core Systems' key with a one-time key made here, posted to the webhook, and
// read back once Core Systems has edited the message to hold the sealed answer. Discord only ever
// holds ciphertext. Only the browser's own crypto is used.

const INFO = new TextEncoder().encode("personnel-wip mailbox v2");
const AAD_Q = new TextEncoder().encode("q"), AAD_A = new TextEncoder().encode("a");
const LIMIT = 2000; // characters in a Discord message

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class MailboxError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

let botKey = null;
async function seal(siteKey, value) {
  botKey ??= await crypto.subtle.importKey("raw", unb64(siteKey), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ephRaw = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: botKey }, eph.privateKey, 256);
  const hkdf = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: ephRaw, info: INFO }, hkdf, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = await pipe(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream("deflate-raw"));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD_Q }, key, plain));
  const blob = new Uint8Array(12 + ct.length);
  blob.set(iv); blob.set(ct, 12);
  return { msg: { v: 2, k: b64(ephRaw), c: b64(blob) }, key };
}

async function open(key, sealed) {
  const raw = unb64(sealed);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12), additionalData: AAD_A }, key, raw.subarray(12));
  return JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(plain), new DecompressionStream("deflate-raw"))));
}

// config: { webhook: "id/token", siteKey, api? (Discord's API unless set: the local dev server sets it) }. Resolves to Core Systems' answer ({ status, ... }); throws MailboxError.
export function mailbox(config) {
  const base = `${config.api ?? "https://discord.com/api"}/webhooks/${config.webhook}`;

  async function post(content) {
    let res;
    try {
      res = await fetch(`${base}?wait=true`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(15000)
      });
    } catch { throw new MailboxError("Can't reach Discord right now. Try again in a moment."); }
    if (res.status === 401 || res.status === 404) throw new MailboxError("The personnel mailbox has moved. Reload the page; if it keeps happening, tell the Council.", 503);
    if (res.status === 429) throw new MailboxError("Too many tries. Wait a moment.", 429);
    if (!res.ok) throw new MailboxError(`Discord answered ${res.status}.`, res.status);
    return (await res.json()).id;
  }

  // Waits for Core Systems to edit message `id`, then deletes nothing (Core Systems does that).
  async function answerOf(id) {
    for (let k = 0; k < 24; k++) {
      await sleep(k < 6 ? 500 : 1200);
      const r = await fetch(`${base}/messages/${id}`, { cache: "no-store" }).catch(() => null);
      if (r?.status === 404) break;
      if (!r?.ok) continue;
      let a = null;
      try { a = JSON.parse((await r.json()).content); } catch { continue; }
      if (a?.re === 2) return a;
    }
    throw new MailboxError("Core Systems didn't answer, so the bot may be offline. Try again later.", 504);
  }

  // Whether a request this size fits in one message.
  async function fits(req) {
    const { msg } = await seal(config.siteKey, req);
    return JSON.stringify(msg).length <= LIMIT;
  }

  async function ask(req) {
    const { msg, key } = await seal(config.siteKey, req);
    const content = JSON.stringify(msg);
    if (content.length > LIMIT) throw new MailboxError("That's too long to send in one go. Shorten it a little.", 413);
    const first = await answerOf(await post(content));
    if (first.error) throw new MailboxError(first.error, first.status);
    let sealed = first.c;
    for (let i = 1; i < (first.n ?? 1); i++) {
      const p = await answerOf(await post(JSON.stringify({ v: 2, part: first.id, i })));
      if (p.error) throw new MailboxError(p.error, p.status);
      sealed += p.c;
    }
    let answer;
    try { answer = await open(key, sealed); } catch { throw new MailboxError("The answer didn't check out. Try again.", 502); }
    if (answer.error) throw new MailboxError(answer.error, answer.status);
    return answer;
  }

  // Sends something that needs no answer (Messages' read receipts), through another webhook. -> Discord's status
  async function tell(req, webhook) {
    const { msg } = await seal(config.siteKey, req);
    const r = await fetch(`${config.api ?? "https://discord.com/api"}/webhooks/${webhook}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: JSON.stringify(msg), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(15000)
    }).catch(() => null);
    return r?.status ?? 0;
  }

  return { ask, fits, tell };
}
